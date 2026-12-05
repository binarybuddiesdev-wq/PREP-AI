import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import { PdfExtractionError } from './pdf-extraction.error.js';
import { PdfStorageService } from './pdf-storage.service.js';
import { PdfTextExtractor } from './pdf-text-extractor.js';
import { validatePdfUpload } from './pdf-upload.validation.js';
import {
  createIdempotencyOperationId,
  createIdempotencyRequestFingerprint,
  requireIdempotencyKey,
} from '@/common/idempotency/index.js';
import { createPdfUploadSourceId } from './pdf-upload-idempotency.js';
import { IDEMPOTENCY_KEY_REUSED } from '@/common/constants/api.constants.js';
import { enqueueBestEffort } from '@/common/jobs/enqueue-best-effort.js';
import { getPdfLimits, type IPdfLimits } from '@/common/utils/pdf-limits.js';
import { isUniqueViolation } from '@/common/utils/prisma-errors.js';
import { pdfUploadQuotaKey } from '@/common/utils/quota-keys.js';
import { getSecondsUntilUtcMidnight, getUtcDay } from '@/common/utils/utc-day.js';

const ACTIVE_STATUSES = ['uploading', 'queued', 'processing', 'ready', 'deleting'];
const MAX_LIST_LIMIT = 50;
const MAX_PDF_REINDEX_OPERATIONS = 100;
const DISPATCH_BATCH_SIZE = 100;
const DISPATCH_CLAIM_TIMEOUT_MS = 30_000;
const REINDEX_SOURCE_NOT_FOUND = 'PDF source not found or cannot be reindexed';
const PDF_PARSE_FAILED_MESSAGE =
  'PDF could not be parsed. Check that the file is a valid, unencrypted PDF.';

interface IPdfReindexOperation {
  operationId: string;
  requestFingerprint: string;
  requestedRevision: number;
}

interface IPdfUploadReplaySource {
  id: string;
  userId: string;
  displayName: string;
  byteSize: number;
  contentHash: string;
  pageCount: number | null;
  status: string;
  activeRevision: number;
  failureCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PdfStorageService,
    private readonly extractor: PdfTextExtractor,
    private readonly jobs: JobQueueService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    @InjectPinoLogger(PdfService.name) private readonly logger: PinoLogger
  ) {}

  async upload(
    buffer: Buffer,
    filename: string,
    mimetype: string,
    userId: string,
    idempotencyKey: string
  ) {
    const limits = getPdfLimits(this.config);
    const { displayName, byteSize } = validatePdfUpload(
      buffer,
      filename,
      mimetype,
      limits.maxFileBytes
    );
    const key = requireIdempotencyKey(idempotencyKey);
    const contentHash = createHash('sha256').update(buffer).digest('hex');
    const sourceId = createPdfUploadSourceId(userId, key);
    const fingerprint = { displayName, byteSize, contentHash };
    const existing = await this.findMatchingUpload(sourceId, userId, fingerprint);
    if (existing) return existing;

    let extraction;
    try {
      extraction = await this.extractor.extract(buffer, limits.maxPages, limits.maxExtractedChars);
    } catch (error) {
      throw this.toExtractionRejection(error);
    }

    try {
      await this.enforceStorageQuota(userId, byteSize, limits);
    } catch (error) {
      const concurrent = await this.findMatchingUpload(sourceId, userId, fingerprint);
      if (concurrent) return concurrent;
      throw error;
    }
    const quotaKey = pdfUploadQuotaKey(userId, getUtcDay());
    try {
      const quota = await this.redis.reserveQuota(
        quotaKey,
        limits.dailyUploadsPerUser,
        getSecondsUntilUtcMidnight()
      );
      if (!quota.allowed) throw new ConflictException('Daily PDF upload limit reached');
    } catch (error) {
      const concurrent = await this.findMatchingUpload(sourceId, userId, fingerprint);
      if (concurrent) return concurrent;
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException('PDF upload quota service is temporarily unavailable', {
        cause: error,
      });
    }

    let source: Awaited<ReturnType<PrismaService['pdfSource']['create']>> | undefined;
    let assetId: string | undefined;
    try {
      source = await this.prisma.pdfSource.create({
        data: {
          id: sourceId,
          userId,
          displayName,
          byteSize,
          contentHash,
          pageCount: extraction.pageCount,
          status: 'uploading',
          activeRevision: 0,
          requestedRevision: 1,
        },
      });
      assetId = await this.storage.upload(buffer, source.id);
      const queued = await this.prisma.pdfSource.update({
        where: { id: source.id },
        data: { assetId, status: 'queued', failureCode: null, dispatchNeeded: true },
      });

      await enqueueBestEffort(this.jobs, this.logger, {
        queueName: JOB_QUEUE_NAMES.PDF_INGESTION,
        data: { idempotencyKey: `pdf:${source.id}:1`, sourceId: source.id, revision: 1 },
        jobName: 'ingest',
        logContext: { sourceId: source.id },
        failureMessage: 'PDF source persisted as queued; worker reconciliation will dispatch it',
      });
      return this.toPublicSource(queued);
    } catch (error) {
      if (!source && isUniqueViolation(error)) {
        await this.releaseUploadQuota(quotaKey);
        const concurrent = await this.findMatchingUpload(sourceId, userId, fingerprint);
        if (concurrent) return concurrent;
        throw new ConflictException('PDF upload key conflicts with an existing source');
      }
      if (source) await this.markUploadFailed(source.id);
      if (assetId) await this.discardUploadedAsset(assetId);
      await this.releaseUploadQuota(quotaKey);
      throw error instanceof ServiceUnavailableException
        ? error
        : new ServiceUnavailableException('PDF upload could not be completed', { cause: error });
    }
  }

  private replayUpload(
    source: IPdfUploadReplaySource,
    userId: string,
    fingerprint: { displayName: string; byteSize: number; contentHash: string }
  ) {
    if (
      source.userId !== userId ||
      source.displayName !== fingerprint.displayName ||
      source.byteSize !== fingerprint.byteSize ||
      source.contentHash !== fingerprint.contentHash
    ) {
      throw new ConflictException(IDEMPOTENCY_KEY_REUSED);
    }
    return this.toPublicSource(source);
  }

  private async findMatchingUpload(
    sourceId: string,
    userId: string,
    fingerprint: { displayName: string; byteSize: number; contentHash: string }
  ) {
    const source = await this.prisma.pdfSource.findFirst({ where: { id: sourceId, userId } });
    return source ? this.replayUpload(source, userId, fingerprint) : undefined;
  }

  private toExtractionRejection(error: unknown): BadRequestException {
    if (!(error instanceof PdfExtractionError)) {
      return new BadRequestException(PDF_PARSE_FAILED_MESSAGE);
    }
    switch (error.failure) {
      case 'no_text':
        return new BadRequestException(
          'This PDF has no selectable text. Scanned PDFs are not supported yet.'
        );
      case 'too_much_text':
        return new BadRequestException('PDF contains too much extractable text');
      case 'too_many_pages':
      case 'invalid_page_limit':
        return new BadRequestException(error.message);
      case 'unparseable':
        return new BadRequestException(PDF_PARSE_FAILED_MESSAGE);
    }
  }

  private async releaseUploadQuota(quotaKey: string): Promise<void> {
    try {
      await this.redis.releaseQuota(quotaKey);
    } catch (error) {
      this.logger.warn({ err: error }, 'Could not release the PDF upload quota reservation');
    }
  }

  private async markUploadFailed(sourceId: string): Promise<void> {
    try {
      await this.prisma.pdfSource.update({
        where: { id: sourceId },
        data: { status: 'failed', failureCode: 'storage_upload_failed' },
      });
    } catch (error) {
      this.logger.warn({ sourceId, err: error }, 'Could not mark the failed PDF upload');
    }
  }

  private async discardUploadedAsset(assetId: string): Promise<void> {
    try {
      await this.storage.delete(assetId);
    } catch (error) {
      this.logger.warn({ assetId, err: error }, 'Could not delete the orphaned PDF asset');
    }
  }

  async list(userId: string, limit = 20) {
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), MAX_LIST_LIMIT);
    const sources = await this.prisma.pdfSource.findMany({
      where: { userId, status: { not: 'deleted' } },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
    return sources.map((source) => this.toPublicSource(source));
  }

  async get(sourceId: string, userId: string) {
    const source = await this.prisma.pdfSource.findFirst({
      where: { id: sourceId, userId, status: { not: 'deleted' } },
    });
    if (!source) throw new NotFoundException('PDF source not found');
    return this.toPublicSource(source);
  }

  async getContent(sourceId: string, userId: string): Promise<Buffer> {
    const source = await this.prisma.pdfSource.findFirst({
      where: { id: sourceId, userId, status: { not: 'deleted' } },
    });
    if (!source) throw new NotFoundException('PDF source not found');
    if (source.status !== 'ready' || !source.assetId) {
      throw new ConflictException('PDF source is not ready for preview');
    }

    return this.storage.download(source.assetId, getPdfLimits(this.config).maxFileBytes);
  }

  async reindex(sourceId: string, userId: string, idempotencyKey: string | undefined) {
    const key = requireIdempotencyKey(idempotencyKey);
    const operationId = createIdempotencyOperationId(userId, `pdf-reindex:${sourceId}`, key);
    const requestFingerprint = createIdempotencyRequestFingerprint('pdf-reindex', { sourceId });
    const source = await this.prisma.pdfSource.findFirst({ where: { id: sourceId, userId } });
    if (!source) throw new NotFoundException(REINDEX_SOURCE_NOT_FOUND);

    const existingOperation = this.findReindexOperation(source.reindexOperations, operationId);
    if (existingOperation)
      return this.replayReindex(sourceId, existingOperation, requestFingerprint);
    if (!['ready', 'failed'].includes(source.status)) {
      throw new NotFoundException(REINDEX_SOURCE_NOT_FOUND);
    }
    if (!source.assetId)
      throw new ConflictException('PDF source file is unavailable for reindexing');

    const revision = source.requestedRevision + 1;
    const operations = this.readReindexOperations(source.reindexOperations);
    const nextOperation: IPdfReindexOperation = {
      operationId,
      requestFingerprint,
      requestedRevision: revision,
    };
    const updated = await this.prisma.pdfSource.updateMany({
      where: {
        id: source.id,
        userId,
        status: source.status,
        requestedRevision: source.requestedRevision,
      },
      data: {
        requestedRevision: revision,
        dispatchNeeded: true,
        failureCode: null,
        reindexOperations: [...operations, nextOperation].slice(
          -MAX_PDF_REINDEX_OPERATIONS
        ) as unknown as Prisma.InputJsonValue,
      },
    });
    if (!updated.count) {
      const concurrentSource = await this.prisma.pdfSource.findFirst({
        where: { id: sourceId, userId },
      });
      if (!concurrentSource || concurrentSource.status === 'deleted') {
        throw new NotFoundException(REINDEX_SOURCE_NOT_FOUND);
      }
      const concurrentOperation = this.findReindexOperation(
        concurrentSource.reindexOperations,
        operationId
      );
      if (concurrentOperation) {
        return this.replayReindex(sourceId, concurrentOperation, requestFingerprint);
      }
      throw new ConflictException('PDF source changed; retry the reindex request');
    }

    await enqueueBestEffort(this.jobs, this.logger, {
      queueName: JOB_QUEUE_NAMES.PDF_INGESTION,
      data: { idempotencyKey: `pdf:${source.id}:${revision}`, sourceId: source.id, revision },
      jobName: 'ingest',
      logContext: { sourceId: source.id, revision },
      failureMessage: 'PDF reindex persisted; worker reconciliation will dispatch it',
    });
    return { id: source.id, status: 'queued' as const, requestedRevision: revision };
  }

  private readReindexOperations(value: unknown): IPdfReindexOperation[] {
    if (!Array.isArray(value)) return [];
    return value.filter(
      (operation): operation is IPdfReindexOperation =>
        typeof operation === 'object' &&
        operation !== null &&
        'operationId' in operation &&
        typeof operation.operationId === 'string' &&
        'requestFingerprint' in operation &&
        typeof operation.requestFingerprint === 'string' &&
        'requestedRevision' in operation &&
        typeof operation.requestedRevision === 'number'
    );
  }

  private findReindexOperation(value: unknown, operationId: string) {
    return this.readReindexOperations(value).find(
      (operation) => operation.operationId === operationId
    );
  }

  private replayReindex(
    sourceId: string,
    operation: IPdfReindexOperation,
    requestFingerprint: string
  ) {
    if (operation.requestFingerprint !== requestFingerprint) {
      throw new ConflictException(IDEMPOTENCY_KEY_REUSED);
    }
    return {
      id: sourceId,
      status: 'queued' as const,
      requestedRevision: operation.requestedRevision,
    };
  }

  async delete(sourceId: string, userId: string) {
    const source = await this.prisma.pdfSource.findFirst({ where: { id: sourceId, userId } });
    if (!source) throw new NotFoundException('PDF source not found');
    if (source.status === 'deleted') return { id: source.id, status: 'deleted' as const };
    if (source.status !== 'deleting') {
      await this.prisma.pdfSource.updateMany({
        where: { id: source.id, userId, status: { not: 'deleted' } },
        data: { status: 'deleting', deletedAt: new Date(), dispatchNeeded: true },
      });
    }
    await enqueueBestEffort(this.jobs, this.logger, {
      queueName: JOB_QUEUE_NAMES.PDF_INGESTION,
      data: {
        idempotencyKey: `pdf-delete:${source.id}`,
        sourceId: source.id,
        revision: source.activeRevision,
      },
      jobName: 'delete',
      logContext: { sourceId: source.id },
      failureMessage: 'PDF deletion persisted; worker reconciliation will dispatch cleanup',
    });
    return { id: source.id, status: 'deleting' as const };
  }

  async dispatchRecoverableSources(): Promise<void> {
    const sources = await this.prisma.pdfSource.findMany({
      where: {
        OR: [{ status: 'queued' }, { dispatchNeeded: true }, { status: 'deleting' }],
      },
      orderBy: { updatedAt: 'asc' },
      take: DISPATCH_BATCH_SIZE,
    });

    for (const source of sources) {
      const claimId = randomUUID();
      const claim = await this.prisma.pdfSource.updateMany({
        where: {
          id: source.id,
          status: source.status,
          dispatchNeeded: source.dispatchNeeded,
          OR: [
            { dispatchClaimedAt: null },
            { dispatchClaimedAt: { lt: new Date(Date.now() - DISPATCH_CLAIM_TIMEOUT_MS) } },
          ],
        },
        data: { dispatchClaimId: claimId, dispatchClaimedAt: new Date() },
      });
      if (!claim.count) continue;

      const isDelete = source.status === 'deleting';
      const enqueued = await enqueueBestEffort(this.jobs, this.logger, {
        queueName: JOB_QUEUE_NAMES.PDF_INGESTION,
        data: {
          idempotencyKey: isDelete
            ? `pdf-delete:${source.id}`
            : `pdf:${source.id}:${source.requestedRevision}`,
          sourceId: source.id,
          revision: isDelete ? source.activeRevision : source.requestedRevision,
        },
        jobName: isDelete ? 'delete' : 'ingest',
        logContext: { sourceId: source.id },
        failureMessage: 'PDF queue dispatch failed; source lease will expire for retry',
      });
      await this.releaseDispatchClaim(source.id, claimId, !isDelete && enqueued);
    }
  }

  private async releaseDispatchClaim(
    sourceId: string,
    claimId: string,
    isDispatchComplete: boolean
  ): Promise<void> {
    try {
      await this.prisma.pdfSource.updateMany({
        where: { id: sourceId, dispatchClaimId: claimId },
        data: {
          dispatchClaimId: null,
          dispatchClaimedAt: null,
          ...(isDispatchComplete ? { dispatchNeeded: false } : {}),
        },
      });
    } catch (error) {
      this.logger.warn({ sourceId, err: error }, 'Could not release the PDF dispatch claim');
    }
  }

  private async enforceStorageQuota(
    userId: string,
    incomingBytes: number,
    limits: IPdfLimits
  ): Promise<void> {
    const sources = await this.prisma.pdfSource.findMany({
      where: { userId, status: { in: ACTIVE_STATUSES } },
      select: { byteSize: true },
    });
    if (sources.length >= limits.maxFilesPerUser) {
      throw new ConflictException('PDF file limit reached');
    }
    const currentBytes = sources.reduce((total, source) => total + source.byteSize, 0);
    if (currentBytes + incomingBytes > limits.maxStorageBytesPerUser) {
      throw new ConflictException('PDF storage limit reached');
    }
  }

  private toPublicSource(source: {
    id: string;
    displayName: string;
    byteSize: number;
    pageCount: number | null;
    status: string;
    activeRevision: number;
    failureCode: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: source.id,
      displayName: source.displayName,
      byteSize: source.byteSize,
      pageCount: source.pageCount,
      status: source.status,
      activeRevision: source.activeRevision,
      failureCode: source.failureCode,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
    };
  }
}

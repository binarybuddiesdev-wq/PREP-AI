import type { ConfigService } from '@nestjs/config';

export const PDF_LIMIT_DEFAULTS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxPages: 400,
  maxExtractedChars: 1_000_000,
  chunkSize: 512,
  chunkOverlap: 64,
  maxFilesPerUser: 10,
  maxStorageBytesPerUser: 50 * 1024 * 1024,
  dailyUploadsPerUser: 9,
} as const;

export interface IPdfLimits {
  maxFileBytes: number;
  maxPages: number;
  maxExtractedChars: number;
  chunkSize: number;
  chunkOverlap: number;
  maxFilesPerUser: number;
  maxStorageBytesPerUser: number;
  dailyUploadsPerUser: number;
}

export function getPdfLimits(config: Pick<ConfigService, 'get'>): IPdfLimits {
  const limit = (key: string, fallback: number) => config.get<number>(key, fallback);
  return {
    maxFileBytes: limit('PDF_MAX_FILE_BYTES', PDF_LIMIT_DEFAULTS.maxFileBytes),
    maxPages: limit('PDF_MAX_PAGES', PDF_LIMIT_DEFAULTS.maxPages),
    maxExtractedChars: limit('PDF_MAX_EXTRACTED_CHARS', PDF_LIMIT_DEFAULTS.maxExtractedChars),
    chunkSize: limit('PDF_CHUNK_SIZE', PDF_LIMIT_DEFAULTS.chunkSize),
    chunkOverlap: limit('PDF_CHUNK_OVERLAP', PDF_LIMIT_DEFAULTS.chunkOverlap),
    maxFilesPerUser: limit('PDF_MAX_FILES_PER_USER', PDF_LIMIT_DEFAULTS.maxFilesPerUser),
    maxStorageBytesPerUser: limit(
      'PDF_MAX_STORAGE_BYTES_PER_USER',
      PDF_LIMIT_DEFAULTS.maxStorageBytesPerUser
    ),
    dailyUploadsPerUser: limit(
      'PDF_DAILY_UPLOADS_PER_USER',
      PDF_LIMIT_DEFAULTS.dailyUploadsPerUser
    ),
  };
}

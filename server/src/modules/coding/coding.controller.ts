import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey } from '@/common/decorators/api-idempotency-key.decorator.js';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CodingExecutionRequestService } from './coding-execution-request.service.js';
import { CodingReviewRequestService } from './coding-review-request.service.js';
import { CodingStatsService } from './coding-stats.service.js';
import { CodingService } from './coding.service.js';
import {
  CodingSessionHistoryDto,
  ExecuteCodingDto,
  ListCodingProblemsDto,
  StartCodingSessionDto,
} from './dto/index.js';
import {
  ApiOperation as ApiOperationEnum,
  ApiRoutes,
  ApiTags as ApiTagsEnum,
} from '@/common/constants/api.constants.js';
import {
  CODING_EXECUTION_FETCHED,
  CODING_EXECUTION_QUEUED,
  CODING_REVIEW_QUEUED,
  CODING_PROBLEM_FETCHED,
  CODING_PROBLEMS_FETCHED,
  CODING_SESSION_COMPLETED,
  CODING_SESSION_FETCHED,
  CODING_SESSION_STARTED,
  CODING_SESSIONS_FETCHED,
  CODING_STATS_FETCHED,
  CODING_SUBMISSION_QUEUED,
} from '@/common/constants/api.constants.js';
import { ClerkAuthGuard, CurrentUser, RolesGuard } from '@/common/index.js';
import {
  CodingProblemResponse,
  CodingProblemsResponse,
  CodingRunResponse,
  CodingSessionCompletedResponse,
  CodingSessionDetailResponse,
  CodingExecutionResponse,
  CodingReviewResponse,
  CodingSessionHistoryResponse,
  CodingSessionStartedResponse,
  CodingStatsResponse,
  CodingSubmitResponse,
} from '@/common/schemas/index.js';

@ApiTags(ApiTagsEnum.CODING)
@Controller(ApiRoutes.CODING)
@ApiBearerAuth()
@UseGuards(ClerkAuthGuard, RolesGuard)
export class CodingController {
  constructor(
    private readonly codingService: CodingService,
    private readonly executionRequests: CodingExecutionRequestService,
    private readonly reviewRequests: CodingReviewRequestService,
    private readonly statsService: CodingStatsService
  ) {}

  @Get('stats')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_GET_STATS })
  @ApiResponse(CodingStatsResponse)
  async getStats(
    @CurrentUser('id') userId: string,
    @CurrentUser('localTestMode') localTestMode: boolean
  ) {
    return {
      message: CODING_STATS_FETCHED,
      data: await this.statsService.getStats(userId, localTestMode),
    };
  }

  @Get('problems')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_LIST_PROBLEMS })
  @ApiResponse(CodingProblemsResponse)
  async listProblems(@Query() dto: ListCodingProblemsDto, @CurrentUser('id') userId: string) {
    return {
      message: CODING_PROBLEMS_FETCHED,
      data: await this.codingService.listProblems(dto, userId),
    };
  }

  @Get('problems/:problemId')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_GET_PROBLEM })
  @ApiResponse(CodingProblemResponse)
  async getProblem(@Param('problemId') problemId: string) {
    return {
      message: CODING_PROBLEM_FETCHED,
      data: await this.codingService.getProblem(problemId),
    };
  }

  @ApiIdempotencyKey()
  @Post('session/start')
  @HttpCode(201)
  @ApiOperation({ summary: ApiOperationEnum.CODING_START_SESSION })
  @ApiResponse(CodingSessionStartedResponse)
  async startSession(
    @Body() dto: StartCodingSessionDto,
    @CurrentUser('id') userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined
  ) {
    return {
      message: CODING_SESSION_STARTED,
      data: await this.codingService.startSession(dto, userId, idempotencyKey),
    };
  }

  @ApiIdempotencyKey()
  @Post('session/:sessionId/run')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: ApiOperationEnum.CODING_RUN_CODE })
  @ApiResponse(CodingRunResponse)
  async runCode(
    @Param('sessionId') sessionId: string,
    @Body() dto: ExecuteCodingDto,
    @CurrentUser('id') userId: string,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return {
      message: CODING_EXECUTION_QUEUED,
      data: await this.executionRequests.runCode(sessionId, userId, dto, idempotencyKey),
    };
  }

  @ApiIdempotencyKey()
  @Post('session/:sessionId/submit')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: ApiOperationEnum.CODING_SUBMIT })
  @ApiResponse(CodingSubmitResponse)
  async submitSolution(
    @Param('sessionId') sessionId: string,
    @Body() dto: ExecuteCodingDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('localTestMode') localTestMode: boolean,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return {
      message: CODING_SUBMISSION_QUEUED,
      data: await this.executionRequests.submitSolution(
        sessionId,
        userId,
        dto,
        idempotencyKey,
        localTestMode
      ),
    };
  }

  @Get('session/:sessionId/executions/:executionId')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_GET_EXECUTION })
  @ApiResponse(CodingExecutionResponse)
  async getExecution(
    @Param('sessionId') sessionId: string,
    @Param('executionId') executionId: string,
    @CurrentUser('id') userId: string
  ) {
    return {
      message: CODING_EXECUTION_FETCHED,
      data: await this.executionRequests.getExecution(sessionId, executionId, userId),
    };
  }

  @Post('session/:sessionId/executions/:executionId/review')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: ApiOperationEnum.CODING_REVIEW_SUBMISSION })
  @ApiResponse(CodingReviewResponse)
  async requestCodeReview(
    @Param('sessionId') sessionId: string,
    @Param('executionId') executionId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('localTestMode') localTestMode: boolean
  ) {
    return {
      message: CODING_REVIEW_QUEUED,
      data: await this.reviewRequests.requestCodeReview(
        sessionId,
        executionId,
        userId,
        localTestMode
      ),
    };
  }

  @Get('session/:sessionId')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_GET_SESSION })
  @ApiResponse(CodingSessionDetailResponse)
  async getSessionDetail(@Param('sessionId') sessionId: string, @CurrentUser('id') userId: string) {
    return {
      message: CODING_SESSION_FETCHED,
      data: await this.codingService.getSessionDetail(sessionId, userId),
    };
  }

  @Post('session/:sessionId/complete')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_COMPLETE_SESSION })
  @ApiResponse(CodingSessionCompletedResponse)
  async completeSession(@Param('sessionId') sessionId: string, @CurrentUser('id') userId: string) {
    return {
      message: CODING_SESSION_COMPLETED,
      data: await this.codingService.completeSession(sessionId, userId),
    };
  }

  @Get('sessions')
  @HttpCode(200)
  @ApiOperation({ summary: ApiOperationEnum.CODING_GET_HISTORY })
  @ApiResponse(CodingSessionHistoryResponse)
  async getSessionHistory(
    @CurrentUser('id') userId: string,
    @Query() dto: CodingSessionHistoryDto
  ) {
    return {
      message: CODING_SESSIONS_FETCHED,
      data: await this.codingService.getSessionHistory(userId, dto),
    };
  }
}

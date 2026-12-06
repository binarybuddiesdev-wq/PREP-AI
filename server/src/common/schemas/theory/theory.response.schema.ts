import {
  successResponseSchema,
  THEORY_SESSION_STARTED,
  THEORY_QUESTIONS_FETCHED,
  THEORY_ANSWER_QUEUED,
  THEORY_ANSWER_EVALUATION_FETCHED,
  THEORY_SESSION_COMPLETED,
  THEORY_SESSION_FETCHED,
  THEORY_SESSIONS_FETCHED,
  THEORY_WEAK_AREAS_FETCHED,
  THEORY_SCORE_TREND_FETCHED,
  THEORY_STATS_FETCHED,
} from '@/common/constants/api.constants.js';
import {
  questionDataSchema,
  questionListDataSchema,
} from '../questions/questions.response.schema.js';

const { referenceAnswer: _referenceAnswer, ...theoryQuestionProperties } =
  questionDataSchema.properties;
const theoryQuestionListDataSchema = {
  ...questionListDataSchema,
  items: { ...questionDataSchema, properties: theoryQuestionProperties },
};

// --- Data Schemas ---

export const theorySessionDataSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    topicId: { type: 'string', nullable: true },
    mode: { type: 'string', example: 'topic' },
    difficulty: { type: 'string', example: 'Mid' },
    totalQuestions: { type: 'number' },
    questionsAnswered: { type: 'number' },
    avgScore: { type: 'number' },
    status: { type: 'string', example: 'in_progress' },
    startedAt: { type: 'string', format: 'date-time' },
    completedAt: { type: 'string', format: 'date-time', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
  },
};

export const theoryAnswerDataSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    sessionId: { type: 'string' },
    questionId: { type: 'string', nullable: true },
    questionText: { type: 'string' },
    userAnswer: { type: 'string' },
    aiScore: { type: 'number', nullable: true },
    aiFeedback: { type: 'string', nullable: true },
    feedbackDetails: {
      type: 'object',
      nullable: true,
      properties: {
        strengths: { type: 'array', items: { type: 'string' } },
        gaps: { type: 'array', items: { type: 'string' } },
        missingConcepts: { type: 'array', items: { type: 'string' } },
      },
    },
    evaluationProvider: { type: 'string', enum: ['nvidia', 'groq'], nullable: true },
    evaluationModel: { type: 'string', nullable: true },
    evaluationPromptVersion: { type: 'string', nullable: true },
    status: { type: 'string', enum: ['queued', 'running', 'completed', 'failed'] },
    failureMessage: { type: 'string', nullable: true },
    startedAt: { type: 'string', format: 'date-time', nullable: true },
    completedAt: { type: 'string', format: 'date-time', nullable: true },
    timeTaken: { type: 'number', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
};

export const theorySessionWithAnswersDataSchema = {
  ...theorySessionDataSchema,
  properties: {
    ...theorySessionDataSchema.properties,
    answers: {
      type: 'array',
      items: theoryAnswerDataSchema,
    },
  },
};

export const theorySessionListDataSchema = {
  type: 'array',
  items: theorySessionDataSchema,
};

export const theoryWeakAreaDataSchema = {
  type: 'object',
  properties: {
    topicId: { type: 'string' },
    topicName: { type: 'string' },
    avgScore: { type: 'number' },
    sessionsCount: { type: 'number' },
    lastPracticed: { type: 'string', format: 'date-time', nullable: true },
  },
};

export const theoryScoreTrendDataSchema = {
  type: 'object',
  properties: {
    date: { type: 'string' },
    avgScore: { type: 'number' },
  },
};

export const theoryStatsDataSchema = {
  type: 'object',
  required: ['dailySessions', 'questionsPerSession', 'localTestMode'],
  properties: {
    dailySessions: {
      type: 'object',
      required: ['used', 'limit'],
      properties: {
        used: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 0 },
      },
    },
    questionsPerSession: { type: 'integer', minimum: 1 },
    localTestMode: {
      type: 'object',
      required: ['available', 'active', 'maxQuestionsPerSession'],
      properties: {
        available: { type: 'boolean' },
        active: { type: 'boolean' },
        maxQuestionsPerSession: { type: 'integer', minimum: 1, maximum: 500 },
      },
    },
  },
};

// --- Swagger Responses ---

export const StartSessionResponse = {
  status: 201,
  description: THEORY_SESSION_STARTED,
  ...successResponseSchema(theorySessionDataSchema, THEORY_SESSION_STARTED),
};

export const GetSessionQuestionsResponse = {
  status: 200,
  description: THEORY_QUESTIONS_FETCHED,
  ...successResponseSchema(theoryQuestionListDataSchema, THEORY_QUESTIONS_FETCHED),
};

export const SubmitAnswerResponse = {
  status: 202,
  description: THEORY_ANSWER_QUEUED,
  ...successResponseSchema(theoryAnswerDataSchema, THEORY_ANSWER_QUEUED),
};

export const GetTheoryAnswerEvaluationResponse = {
  status: 200,
  description: THEORY_ANSWER_EVALUATION_FETCHED,
  ...successResponseSchema(theoryAnswerDataSchema, THEORY_ANSWER_EVALUATION_FETCHED),
};

export const CompleteSessionResponse = {
  status: 200,
  description: THEORY_SESSION_COMPLETED,
  ...successResponseSchema(theorySessionDataSchema, THEORY_SESSION_COMPLETED),
};

export const GetSessionDetailResponse = {
  status: 200,
  description: THEORY_SESSION_FETCHED,
  ...successResponseSchema(theorySessionWithAnswersDataSchema, THEORY_SESSION_FETCHED),
};

export const GetSessionHistoryResponse = {
  status: 200,
  description: THEORY_SESSIONS_FETCHED,
  ...successResponseSchema(theorySessionListDataSchema, THEORY_SESSIONS_FETCHED),
};

export const GetWeakAreasResponse = {
  status: 200,
  description: THEORY_WEAK_AREAS_FETCHED,
  ...successResponseSchema(
    { type: 'array', items: theoryWeakAreaDataSchema },
    THEORY_WEAK_AREAS_FETCHED
  ),
};

export const GetScoreTrendResponse = {
  status: 200,
  description: THEORY_SCORE_TREND_FETCHED,
  ...successResponseSchema(
    { type: 'array', items: theoryScoreTrendDataSchema },
    THEORY_SCORE_TREND_FETCHED
  ),
};

export const GetTheoryStatsResponse = {
  status: 200,
  description: THEORY_STATS_FETCHED,
  ...successResponseSchema(theoryStatsDataSchema, THEORY_STATS_FETCHED),
};

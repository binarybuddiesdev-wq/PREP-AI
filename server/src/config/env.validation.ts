import { z } from 'zod';
import { PDF_LIMIT_DEFAULTS } from '@/common/utils/pdf-limits.js';
import { hasExplicitCorsOrigins } from './cors-origins.js';

const MAX_TCP_PORT = 65_535;
const MAX_TRUSTED_PROXY_HOPS = 10;

const portSchema = (defaultPort: number) =>
  z.coerce.number().int().min(1).max(MAX_TCP_PORT).optional().default(defaultPort);
const positiveIntegerSchema = (defaultValue: number) =>
  z.coerce.number().int().positive().optional().default(defaultValue);

export const trustProxyHopsSchema = z.coerce
  .number()
  .int()
  .min(0)
  .max(MAX_TRUSTED_PROXY_HOPS)
  .optional()
  .default(0);

export const envSchema = z
  .object({
    PORT: portSchema(3000),
    HOST: z.string().min(1).optional(),
    TRUST_PROXY_HOPS: trustProxyHopsSchema,
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    LOCAL_TEST_MODE_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .default('false')
      .transform((value) => value === 'true'),
    LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION: z.coerce
      .number()
      .int()
      .min(10)
      .max(500)
      .optional()
      .default(100),
    LOCAL_TEST_MODE_DAILY_SESSIONS: z.coerce.number().int().positive().optional().default(1_000),
    LOCAL_TEST_MODE_DAILY_SOLVED: z.coerce.number().int().positive().optional().default(1_000),
    LOCAL_TEST_MODE_DAILY_REVIEWS: z.coerce.number().int().positive().optional().default(1_000),
    METRICS_BEARER_TOKEN: z.string().min(32).optional(),
    DATABASE_URL: z.string().optional(),
    POSTGRESQL_URL: z.string().optional(),
    POSTGRESQL_WORKER_URL: z.string().optional(),
    RAZORPAY_KEY_ID: z.string().min(1).optional(),
    RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(1).optional(),
    RAZORPAY_PLAN_ID_MONTHLY: z.string().min(1).optional(),
    RAZORPAY_PLAN_ID_YEARLY: z.string().min(1).optional(),
    PISTON_URL: z.string().url().optional().default('http://127.0.0.1:2000'),
    PISTON_EXECUTION_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    REDIS_HOST: z.string().optional().default('localhost'),
    REDIS_PORT: portSchema(6379),
    JOBS_WORKER_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .default('true')
      .transform((value) => value === 'true'),
    QUESTION_BANK_MAX_BATCHES_PER_DAY: z.coerce.number().int().positive().optional().default(40),
    CORS_ORIGIN: z.string().optional().default('*'),
    CLERK_SECRET_KEY: z.string().min(1).optional(),
    CLERK_WEBHOOK_SECRET: z.string().min(1).optional(),
    CLERK_AUTHORIZED_PARTIES: z.string().optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    RESEND_FROM_EMAIL: z.string().min(3).optional(),
    EMAIL_UNSUBSCRIBE_SECRET: z.string().min(32).optional(),
    API_BASE_URL: z.string().url().optional(),
    GEMINI_API_KEY: z.string().optional(),
    MASTRA_API_KEY: z.string().optional(),
    NVIDIA_API_KEY: z.string().optional(),
    NVIDIA_BASE_URL: z.string().optional().default('https://integrate.api.nvidia.com/v1'),
    NVIDIA_MODEL: z.string().optional().default('nvidia/nemotron-3.5-bolt-e4b'),
    GROQ_API_KEY: z.string().optional(),
    GROQ_BASE_URL: z.string().optional().default('https://api.groq.com/openai/v1'),
    GROQ_MODEL: z.string().optional().default('qwen/qwen3.8-27b'),
    NVIDIA_EMBEDDING_BASE_URL: z.string().url().optional(),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    PDF_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.maxFileBytes),
    PDF_MAX_PAGES: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.maxPages),
    PDF_MAX_EXTRACTED_CHARS: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.maxExtractedChars),
    PDF_CHUNK_SIZE: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.chunkSize),
    PDF_CHUNK_OVERLAP: z.coerce
      .number()
      .int()
      .nonnegative()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.chunkOverlap),
    PDF_MAX_FILES_PER_USER: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.maxFilesPerUser),
    PDF_MAX_STORAGE_BYTES_PER_USER: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.maxStorageBytesPerUser),
    PDF_DAILY_UPLOADS_PER_USER: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .default(PDF_LIMIT_DEFAULTS.dailyUploadsPerUser),
    PDF_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).optional().default(0.15),
    AI_DAILY_TOKENS_FREE: z.coerce.number().int().positive().optional().default(400_000),
    AI_DAILY_TOKENS_PREMIUM: z.coerce.number().int().positive().optional().default(2_000_000),
    // Force a specific provider: undefined = auto-failover (NVIDIA first, Groq fallback),
    // 'nvidia' = NVIDIA only, 'groq' = Groq only.
    LLM_PROVIDER: z.enum(['nvidia', 'groq']).optional(),

    // Role-Based Limits — Theory
    THEORY_DAILY_SESSIONS_FREE: positiveIntegerSchema(3),
    THEORY_DAILY_SESSIONS_PREMIUM: positiveIntegerSchema(999),
    THEORY_QUESTIONS_PER_SESSION_FREE: positiveIntegerSchema(10),
    THEORY_QUESTIONS_PER_SESSION_PREMIUM: positiveIntegerSchema(30),

    // Role-Based Limits — Coding
    CODING_DAILY_SOLVED_FREE: positiveIntegerSchema(5),
    CODING_DAILY_SOLVED_PREMIUM: positiveIntegerSchema(999),
    CODING_DAILY_REVIEWS_FREE: positiveIntegerSchema(3),
    CODING_DAILY_REVIEWS_PREMIUM: positiveIntegerSchema(999),
  })
  .passthrough()
  .refine(
    (data) => {
      if (data.NODE_ENV !== 'test') {
        if (!data.DATABASE_URL) return false;
      }
      return true;
    },
    {
      message: "DATABASE_URL is required when NODE_ENV is not 'test'",
      path: ['DATABASE_URL'],
    }
  )
  .refine((data) => data.NODE_ENV !== 'production' || Boolean(data.POSTGRESQL_WORKER_URL), {
    message: 'POSTGRESQL_WORKER_URL is required in production',
    path: ['POSTGRESQL_WORKER_URL'],
  })
  .refine((data) => data.NODE_ENV !== 'production' || !data.LOCAL_TEST_MODE_ENABLED, {
    message: 'LOCAL_TEST_MODE_ENABLED cannot be enabled in production',
    path: ['LOCAL_TEST_MODE_ENABLED'],
  })
  .superRefine((data, context) => {
    if (data.NODE_ENV !== 'production') return;

    const requiredInProduction = {
      CLERK_SECRET_KEY: data.CLERK_SECRET_KEY,
      CLERK_WEBHOOK_SECRET: data.CLERK_WEBHOOK_SECRET,
    };
    for (const [name, value] of Object.entries(requiredInProduction)) {
      if (!value) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${name} is required in production`,
          path: [name],
        });
      }
    }
    if (!hasExplicitCorsOrigins(data.CORS_ORIGIN)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CORS_ORIGIN must list explicit origins in production (no wildcard)',
        path: ['CORS_ORIGIN'],
      });
    }
  });

export type TEnv = z.infer<typeof envSchema>;

export const validateEnv = (config: Record<string, unknown>) => {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const errors = JSON.stringify(result.error.format(), null, 2);
    throw new Error(`Invalid environment variables:\n${errors}`);
  }
  return result.data;
};

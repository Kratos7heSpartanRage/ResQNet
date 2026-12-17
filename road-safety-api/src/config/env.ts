import 'dotenv/config';
import { z } from 'zod';

const DEFAULT_DEV_S3_CREDS = new Set(['minioadmin', 'minioadmin_dev_password']);

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('0.0.0.0'),

    DATABASE_URL: z.string().min(1),
    TEST_DATABASE_URL: z.string().optional(),
    PG_SSL: z.enum(['true', 'false']).default('false'),
    PG_POOL_MAX: z.coerce.number().int().min(2).max(100).default(20),
    PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10_000),

    JWT_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    BYSTANDER_JWT_SECRET: z.string().min(32),

    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().default('ap-south-1'),
    S3_BUCKET: z.string().default('incident-media'),
    S3_ACCESS_KEY: z.string().min(1).default('minioadmin'),
    S3_SECRET_KEY: z.string().min(1).default('minioadmin_dev_password'),
    S3_FORCE_PATH_STYLE: z
      .string()
      .optional()
      .transform((v) => v === 'true'),

    REDIS_URL: z.string().url().optional(),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    ENABLE_SWAGGER: z.enum(['true', 'false']).optional(),
    METRICS_TOKEN: z.string().min(16).optional(),
    RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().optional(),
    HTTP_KEEP_ALIVE_TIMEOUT_MS: z.coerce.number().int().positive().default(65_000),
    BULLMQ_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    BULLMQ_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(40),
    BULLMQ_RATE_LIMIT_DURATION_MS: z.coerce.number().int().min(100).default(1000),
  })
  .superRefine((env, ctx) => {
    const distinctSecrets = new Set([
      env.JWT_SECRET,
      env.JWT_REFRESH_SECRET,
      env.BYSTANDER_JWT_SECRET,
    ]);
    if (distinctSecrets.size !== 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'JWT_SECRET, JWT_REFRESH_SECRET, and BYSTANDER_JWT_SECRET must all be distinct.',
        path: ['JWT_SECRET'],
      });
    }

    if (env.NODE_ENV === 'production') {
      if (
        DEFAULT_DEV_S3_CREDS.has(env.S3_ACCESS_KEY) ||
        DEFAULT_DEV_S3_CREDS.has(env.S3_SECRET_KEY)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Default MinIO credentials are forbidden when NODE_ENV=production.',
          path: ['S3_ACCESS_KEY'],
        });
      }
      if (!env.REDIS_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'REDIS_URL is required in production for multi-replica WS, BullMQ, and rate limits.',
          path: ['REDIS_URL'],
        });
      }
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(overrides?: Partial<Record<keyof AppEnv, string>>): AppEnv {
  const merged = { ...process.env, ...overrides };
  return EnvSchema.parse(merged);
}

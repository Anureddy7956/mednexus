import 'dotenv/config';
import { z } from 'zod';

/** All configuration comes from environment variables, validated once at boot. */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default(''),
  AUTH_DEV_LOGIN: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().default(''),
  AI_SERVICE_URL: z.string().default(''),
  AI_SERVICE_SECRET: z.string().default(''),
  S3_BUCKET: z.string().default(''),
  AWS_REGION: z.string().default('ap-south-1'),
  PUBLIC_BASE_URL: z.string().default('http://localhost:4000'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production' && env.AUTH_DEV_LOGIN) {
  console.error('AUTH_DEV_LOGIN must be false in production.');
  process.exit(1);
}

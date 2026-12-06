import 'dotenv/config';
import { z } from 'zod';

/** Indian numbers are compared by their last 10 digits, so "+91 98450 12345" and "9845012345" match. */
export const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10);
function phoneList(v: string) {
  return v.split(',').map((p) => p.trim()).filter(Boolean).map(phoneKey);
}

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
  S3_ENDPOINT: z.string().default(''), // only for S3-compatible stores such as Cloudflare R2
  STORAGE: z.enum(['local', 'db']).default('local'), // used when S3_BUCKET is empty
  // Phone-only sign-in for a closed test group. Comma-separated numbers; empty = anyone (development only).
  DEMO_LOGIN_PHONES: z.string().default('').transform(phoneList),
  // Numbers that may sign in AND become verified doctors (so the team can test the doctor flow).
  DEMO_DOCTOR_PHONES: z.string().default('').transform(phoneList),
  // Run the reminder/missed-dose job inside the API process (hosts without a separate worker).
  RUN_WORKER: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  PUBLIC_BASE_URL: z.string().default(''), // empty in dev = use the request's host
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

// Phone-only sign-in on a public server is allowed only for a fixed list of test numbers.
if (env.NODE_ENV === 'production' && env.AUTH_DEV_LOGIN && env.DEMO_LOGIN_PHONES.length === 0) {
  console.error('AUTH_DEV_LOGIN in production requires DEMO_LOGIN_PHONES (the team\'s test numbers).');
  process.exit(1);
}

import { execSync } from 'node:child_process';

/** Applies migrations to the separate test database (never the dev database). */
export default function setup() {
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: 'postgresql://mednexus:mednexus_dev@localhost:5433/mednexus_test?schema=public' },
  });
}

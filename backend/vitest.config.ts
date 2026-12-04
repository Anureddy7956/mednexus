import { defineConfig } from 'vitest/config';

export const TEST_DB = 'postgresql://mednexus:mednexus_dev@localhost:5433/mednexus_test?schema=public';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      REDIS_URL: '',
      AI_SERVICE_URL: '',
      AUTH_DEV_LOGIN: 'true',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    },
    globalSetup: './tests/globalSetup.ts',
    fileParallelism: false,
  },
});

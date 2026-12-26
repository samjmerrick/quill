import { defineConfig } from 'vitest/config';

// Logic tests: no PocketBase. The sync tests (test/sync.pb.test.ts) need one: `npm run test:sync`.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], exclude: ['test/**/*.pb.test.ts'] },
});

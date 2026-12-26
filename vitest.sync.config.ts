import { defineConfig } from 'vitest/config';

// Runs two "devices" against a real Quill started by scripts/with-quill.mjs.
export default defineConfig({
  test: { include: ['test/**/*.pb.test.ts'], testTimeout: 30000, hookTimeout: 30000, fileParallelism: false },
});

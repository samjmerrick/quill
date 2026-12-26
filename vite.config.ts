import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Hosted, the server (server/main.ts) answers at the app's own address. In development, what's its own is passed to one at
// QUILL_URL, started with this address as its PUBLIC_URL (CONTRIBUTING.md).
const target = process.env.QUILL_URL ?? 'http://127.0.0.1:8000';
const proxy = Object.fromEntries(['/api', '/auth', '/oauth', '/mcp', '/.well-known'].map((path) => [path, { target }]));
export default defineConfig({
  plugins: [preact()],
  // One bundle with the editor (Tiptap), Yjs and KaTeX in it, so everything, equations included, works offline.
  build: { chunkSizeWarningLimit: 1200 },
  server: { proxy },
  preview: { proxy },
});

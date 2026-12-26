import { defineConfig } from 'vite';

// The server and its commands (server/, run by bin/quill), each a file with everything it uses bundled in, so the image
// needs no node_modules. All side by side, since the server finds the rest of Quill from where it is.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: true,
    outDir: 'dist-server',
    target: 'node22',
    emptyOutDir: true,
    rollupOptions: { input: { main: 'server/main.ts', 'sample-data': 'server/sample-data.ts', 'restore-command': 'server/restore-command.ts' }, output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' } },
  },
  ssr: { noExternal: true },
});

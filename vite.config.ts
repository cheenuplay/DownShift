import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { devPageMiddleware } from './server/dev-page.js';
import { createServerRuntime } from './server/runtime.js';

export default defineConfig({
  plugins: [
    {
      name: 'gearup-server-api',
      configureServer(server) {
        const runtime = createServerRuntime();
        server.middlewares.use(devPageMiddleware);
        server.middlewares.use(runtime.middleware);
        server.httpServer?.once('close', runtime.close);
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        game: resolve(process.cwd(), 'index.html'),
        dev: resolve(process.cwd(), 'dev/index.html'),
      },
    },
  },
});

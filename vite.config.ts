import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import { createApplicationApiMiddleware } from './server/application-api.js';
import { devPageMiddleware } from './server/dev-page.js';

export default defineConfig({
  plugins: [
    {
      name: 'gearup-server-api',
      configureServer(server) {
        const env = { ...loadEnv(server.config.mode, process.cwd(), ''), ...process.env };
        server.middlewares.use(devPageMiddleware);
        server.middlewares.use(createApplicationApiMiddleware(env));
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/examples/')) return 'three-addons';
          if (id.includes('/node_modules/three/')) return 'three';
        },
      },
      input: {
        game: resolve(process.cwd(), 'index.html'),
        dev: resolve(process.cwd(), 'dev/index.html'),
      },
    },
  },
});

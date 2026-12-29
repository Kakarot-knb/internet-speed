import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { speedMiddleware } from './server/speedMiddleware';

function signalSpeedApiPlugin(): Plugin {
  return {
    name: 'signal-speed-api',
    configureServer(server) {
      server.middlewares.use(speedMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(speedMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), signalSpeedApiPlugin()],
});

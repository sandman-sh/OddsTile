import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { apiMiddleware } from './server/api.js';

function setup(server) {
  const env = loadEnv(server.config.mode, server.config.envDir, 'ODDSTILE_');
  server.middlewares.use(apiMiddleware({
    database: env.ODDSTILE_AUTH_DB, origin: env.ODDSTILE_ORIGIN,
    endpoint: env.ODDSTILE_DEVNET_RPC, provider: env.ODDSTILE_RPC_PROVIDER,
  }));
}

const accounts = {
  name: 'oddstile-accounts',
  configureServer: setup,
  configurePreviewServer: setup,
};

export default defineConfig({
  plugins: [react(), accounts],
  define: { global: 'globalThis' },
  resolve: { dedupe: ['@solana/web3.js', 'buffer'] },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('/node_modules/@solana/web3.js/')) return 'solana';
        },
      },
    },
  },
});

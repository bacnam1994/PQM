/// <reference types="vitest" />

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backendApiUrl = process.env.VITE_BACKEND_API_URL || env.VITE_BACKEND_API_URL;

  if (mode === 'production') {
    if (!backendApiUrl || !backendApiUrl.trim()) {
      throw new Error(
        'SECURITY BUILD GUARD: Missing mandatory environment variable VITE_BACKEND_API_URL in production build. Production bundles must have external backend authority URL configured.'
      );
    }
    const trimmed = backendApiUrl.trim();
    if (trimmed.includes('localhost') || trimmed.includes('127.0.0.1')) {
      throw new Error(
        `SECURITY BUILD GUARD: VITE_BACKEND_API_URL must NOT be localhost or 127.0.0.1 in production build! Received: ${trimmed}`
      );
    }
    if (!trimmed.startsWith('https://')) {
      throw new Error(
        `SECURITY BUILD GUARD: VITE_BACKEND_API_URL must use HTTPS protocol in production build! Received: ${trimmed}`
      );
    }
  }

  return {
    // Firebase Hosting phục vụ từ root '/' — không cần prefix như GitHub Pages
    base: '/',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@pqm/release-engine': path.resolve(__dirname, './packages/release-engine/src/index.ts'),
      },
    },
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(
        process.env.VITE_APP_VERSION || `v11.102.${Math.floor(Date.now() / 1000)}`
      ),
      'import.meta.env.VITE_BUILD_TIME': JSON.stringify(new Date().toISOString()),
    },
    plugins: [
      react(),
      {
        name: 'vite-plugin-generate-version',
        buildStart() {
          const appVersion =
            process.env.VITE_APP_VERSION || `v11.102.${Math.floor(Date.now() / 1000)}`;
          const versionPayload = JSON.stringify(
            {
              version: appVersion,
              buildTime: new Date().toISOString(),
            },
            null,
            2
          );
          try {
            const publicDir = path.resolve(__dirname, 'public');
            if (fs.existsSync(publicDir)) {
              fs.writeFileSync(path.join(publicDir, 'version.json'), versionPayload, 'utf8');
            }
          } catch (e) {
            console.warn('[Vite] Không thể ghi public/version.json:', e);
          }
        },
      },
    ],
    build: {
      minify: 'esbuild',
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (norm.includes('/node_modules/')) {
              if (norm.includes('/@headlessui/react/') || norm.includes('/@heroicons/react/')) {
                return 'vendor-ui';
              }
              if (norm.includes('/@tanstack/react-query') || norm.includes('/@tanstack/query-')) {
                return 'vendor-query';
              }
              if (norm.includes('/@tanstack/react-virtual/')) {
                return 'vendor-virtual';
              }
              if (
                norm.includes('/node_modules/react/') ||
                norm.includes('/node_modules/react-dom/') ||
                norm.includes('/node_modules/react-router') ||
                norm.includes('/node_modules/scheduler/')
              ) {
                return 'vendor-react';
              }
              if (
                norm.includes('/node_modules/motion/') ||
                norm.includes('/node_modules/framer-motion/')
              ) {
                return 'vendor-motion';
              }
              if (norm.includes('/node_modules/recharts/') || norm.includes('/node_modules/d3-')) {
                return 'vendor-charts';
              }
              if (norm.includes('/@google/generative-ai/')) {
                return 'vendor-ai';
              }
              if (norm.includes('/node_modules/zod/')) {
                return 'vendor-validation';
              }
              if (
                norm.includes('/node_modules/firebase/') ||
                norm.includes('/node_modules/@firebase/')
              ) {
                return 'vendor-firebase';
              }
            }
            if (
              norm.includes('/src/domain/') ||
              norm.includes('/src/domains/') ||
              norm.includes('/src/workflow/') ||
              norm.includes('/src/repositories/')
            ) {
              return 'pqm-core';
            }
            return undefined;
          },
        },
      },
    },
    esbuild: {
      drop: mode === 'production' ? ['console', 'debugger'] : [],
    },
  };
});

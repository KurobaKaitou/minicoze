import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { mockSsePlugin } from './build/mock-sse-plugin';

// 开发期 /api 代理到本地 Go 后端（MSW 开启时不会走到代理）。
// 对接后端时：设置 VITE_ENABLE_MOCK=false，再 `go run ./backend` 即可。
export default defineConfig({
  plugins: [react(), mockSsePlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: false,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // 三方库分包：页面代码改动时不重新下载 vendor
        manualChunks: {
          react: [
            'react',
            'react-dom',
            'react-router-dom',
            '@tanstack/react-query',
            'zustand',
          ],
          antd: ['antd', '@ant-design/icons'],
          markdown: [
            'react-markdown',
            'remark-gfm',
            'rehype-highlight',
            'highlight.js',
          ],
        },
      },
    },
  },
});

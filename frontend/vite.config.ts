import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { mockSsePlugin } from './build/mock-sse-plugin';

// 开发期 /api 代理到本地 Go 后端(默认 :8888,由 backend LISTEN_ADDR 决定)。
// MSW 开启时 mock 域的请求不会走到代理;未 mock 的域(如已对接的用户域)直连后端。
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
        target: 'http://127.0.0.1:8888',
        changeOrigin: false,
      },
    },
  },
  optimizeDeps: {
    // @ant-design/x 主包 re-export code-highlighter → react-syntax-highlighter,
    // 该混合包默认预构建易失败(产物缺失导致依赖链 404 → 页面白屏), 显式收编
    include: ['@ant-design/x', 'react-syntax-highlighter'],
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

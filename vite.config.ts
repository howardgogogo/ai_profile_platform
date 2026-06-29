import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { ProxyOptions } from 'vite'
import { resolve } from 'path'
import pkg from './package.json'

const BACKEND = 'http://127.0.0.1:9000'

function createProxyConfig(): ProxyOptions {
  return {
    target: BACKEND,
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.removeHeader('origin')
        proxyReq.removeHeader('referer')
      })
      proxy.on('proxyRes', (proxyRes) => {
        // 图片等静态化资源（如员工头像）允许缓存，避免每次进页面都重新下载导致
        // 占位符先闪一下；其余 API 数据仍强制不缓存以防脏读。
        const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase()
        const isCacheableImage = contentType.startsWith('image/')
        if (!isCacheableImage) {
          proxyRes.headers['cache-control'] = 'no-cache, no-store, must-revalidate'
          proxyRes.headers['pragma'] = 'no-cache'
          proxyRes.headers['expires'] = '0'
        }
        proxyRes.headers['x-accel-buffering'] = 'no'
      })
    },
    timeouts: {
      proxyTimeout: 120000,
      upstreamTimeout: 120000,
    },
  }
}

export default defineConfig({
  root: 'packages/client',
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'packages/client/src'),
    },
  },
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    minify: 'esbuild',
    sourcemap: false,
    target: 'es2020',
    chunkSizeWarningLimit: 1000,
    cssCodeSplit: true,
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'lucide-react',
      'socket.io-client',
      // markdown 渲染链路，多个页面间接依赖，预打包避免中途 re-optimize
      'react-markdown',
      'remark-gfm',
      'rehype-highlight',
    ],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': createProxyConfig(),
      '/v1': createProxyConfig(),
      '/health': createProxyConfig(),
      '/upload': createProxyConfig(),
      '/webhook': createProxyConfig(),
      '/socket.io': {
        target: BACKEND,
        ws: true,
      },
      '/chat-run': {
        target: BACKEND,
        ws: true,
      },
    },
  },
})
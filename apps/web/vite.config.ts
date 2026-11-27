import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 显式绑 IPv4：默认的 localhost 在部分 Windows 环境只解析到 ::1，代理与探活会对不上
    host: '127.0.0.1',
    port: 5173,
    watch: {
      // 编辑器写入会先在 src 下开一个 .xxx.tmpdir，随即删掉；watch 到它会在 Windows 上 EBUSY 崩掉整个 dev
      ignored: ['**/*.tmpdir', '**/*.tmpdir/**'],
    },
    proxy: {
      // SSE 也走这个代理，http-proxy 默认支持流式
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
})

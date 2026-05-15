import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3090,
    proxy: {
      '/api': 'http://localhost:8648',
      '/socket.io': {
        target: 'http://localhost:8648',
        ws: true
      }
    }
  }
})
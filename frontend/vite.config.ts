import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const api = { '/api': { target: 'http://127.0.0.1:8000' } }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // host: true lets a phone on the same Wi-Fi open the dev server.
  server: { host: true, port: 5173, proxy: api },
  preview: { host: true, port: 4173, proxy: api },
  build: { chunkSizeWarningLimit: 1600 },
})

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Root-relative URLs so built assets resolve as /assets/*.js on Netlify.
  base: '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Forward /api/* and /socket.io/* to the backend
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})

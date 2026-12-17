import { defineConfig } from 'vite'

// Aspire passes the backend URL as MAC_HTTP; without Aspire, the Mac app's default port.
const backend = process.env.MAC_HTTP ?? 'http://localhost:5180'

export default defineConfig({
  base: './', // works both at the Mac backend root and under a GitHub Pages subpath
  server: {
    host: true, // reachable from the phone on the LAN
    port: Number(process.env.PORT) || 5173,
    proxy: {
      '/ws': { target: backend, ws: true },
      '/api': backend,
    },
  },
})

import { defineConfig } from 'vite'
import base from './vite.config.ts'

// Never load local secrets or proxy fixture requests to an actual backend.
export default defineConfig({ ...base, envDir: false,
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('') },
  server: { host: '127.0.0.1', port: 4187, strictPort: true },
})

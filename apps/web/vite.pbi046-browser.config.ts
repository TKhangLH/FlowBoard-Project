import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  envDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), 'import.meta.env.VITE_API_URL': JSON.stringify('') },
  plugins: [react()],
  build: {
    outDir: resolve('node_modules/.cache/pbi046-browser'),
    emptyOutDir: false,
    minify: false,
    lib: { entry: resolve('integration/browser-entry.tsx'), formats: ['es'], fileName: () => 'pbi046-browser.js' },
    rolldownOptions: { output: { inlineDynamicImports: true } },
  },
})

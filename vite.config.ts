import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base so the build works at any path (GitHub Pages /reuse_map/, Netlify root, …)
export default defineConfig({
  base: './',
  plugins: [react()],
})

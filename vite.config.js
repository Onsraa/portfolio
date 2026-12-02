import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { resolve } from 'path'

// preact instead of react: same api (the preset maps `react` imports to preact/compat), ~40 kb less
export default defineConfig({
  plugins: [preact()],
  resolve: {
    alias: {
      '@pages': resolve(__dirname, './src/pages'),
    },
  },
})

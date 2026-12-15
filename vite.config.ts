import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8000', changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    // e2e/ — Playwright-спеки против живого стенда, не юнит-уровень
    exclude: ['**/node_modules/**', 'e2e/**'],
    // тест не зависит от порядка и соседей (openspec: tests-isolation-parallel): моки
    // возвращаются к реализациям из фабрик перед каждым тестом, порядок перемешан —
    // seed печатается в шапке прогона (повтор: --sequence.seed=N)
    mockReset: true,
    sequence: { shuffle: true },
  },
})

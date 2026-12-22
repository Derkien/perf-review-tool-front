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
    // .only в тесте — красный, а не «зелёный» прогон одного теста (полный набор — все тесты)
    allowOnly: false,
    // дефолтных 5с нет под нагрузкой хоста (сборка образов): обычно самый медленный тест
    // идёт ~1,2с, под нагрузкой — в 5–15 раз дольше; зависание и так видно по времени прогона
    testTimeout: 30_000,
  },
})

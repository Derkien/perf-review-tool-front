import { defineConfig } from '@playwright/test'

// E2E против ИЗОЛИРОВАННЫХ эфемерных стеков (compose.e2e.yaml: nginx → api), мир создаёт
// scripts/seed_demo.py, подъём и снос — scripts/e2e.sh. Адрес берётся из E2E_BASE_URL:
// обёртка поднимает E2E_SHARDS стеков (по умолчанию 4) и на каждом гоняет свой
// последовательный прогон. Живой стенд :8080 e2e не трогает: тесты не оставляют следов
// в его БД по построению.
// Запуск: npm run test:e2e (обёртка scripts/e2e.sh; отдельный спек — подстрокой имени).
// Vitest — компонентный уровень.
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // сценарии меняют данные e2e-стенда — строго последовательно
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:8081',
    locale: 'ru-RU',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})

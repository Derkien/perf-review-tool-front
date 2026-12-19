import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'

/**
 * Страж светлой схемы (openspec: app-color-scheme-light, задача 1.2): при эмуляции
 * тёмной темы ОС интерфейс остаётся светлым — фон страницы, таблицы и диалога не
 * переключается по prefers-color-scheme. Проверка computed-цветами (каждый канал
 * RGB ≥ 200) и color-scheme на корне документа.
 */

const SHOT_DIR = 'e2e/screenshots/color-scheme'

test.use({ colorScheme: 'dark' })

/** «rgb(r, g, b)» → каждый канал ≥ 200 — светлый фон */
async function assertLightBg(locator: { evaluate: (fn: (el: HTMLElement) => string) => Promise<string> }, what: string) {
  const bg = await locator.evaluate((el) => getComputedStyle(el).backgroundColor)
  const channels = (bg.match(/\d+/g) || []).map(Number)
  expect(channels.length, `${what}: backgroundColor ${bg}`).toBeGreaterThanOrEqual(3)
  for (const c of channels) expect(c, `${what}: канал ${c} в ${bg}`).toBeGreaterThanOrEqual(200)
}

test('тёмная тема ОС: дашборд, уведомления и диалог остаются светлыми', async ({ page }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, USERS.admin)

  // дашборд: фон страницы светлый
  await page.goto('/#/dashboard')
  await expect(page.getByRole('heading', { name: 'Дашборд цикла' })).toBeVisible()
  await assertLightBg(page.locator('body'), 'фон body на дашборде')

  // уведомления: журнал-таблица светлая
  await page.goto('/#/notifications')
  await expect(page.getByRole('heading', { name: 'Уведомления' })).toBeVisible()
  await assertLightBg(page.locator('body'), 'фон body на уведомлениях')
  await assertLightBg(page.locator('[data-testid="notifications-table"] .p-datatable-thead th').first(),
    'фон таблицы уведомлений')

  // диалог: «Новый цикл» на дашборде (открывается без изменения данных)
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: 'Новый цикл' }).click()
  const dialog = page.locator('.p-dialog')
  await expect(dialog).toBeVisible()
  await assertLightBg(dialog, 'фон диалога')

  // корень документа объявляет светлую схему: поля и полосы прокрутки светлые
  const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  expect(scheme).toBe('light')

  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-dark-os.png` })
})

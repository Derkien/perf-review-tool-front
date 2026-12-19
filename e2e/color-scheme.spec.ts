import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { login, USERS } from './helpers'

/**
 * Страж светлой схемы (openspec: app-color-scheme-light, задача 1.2): тема ОС на
 * интерфейс не влияет. На той же странице эмуляция светлой темы сменяется на тёмную —
 * у каждого элемента те же цвет текста, фона, рамки и заливки/обводки (computed
 * style). Плюс фон страницы, шапки таблицы и диалога — светлый, корень документа
 * объявляет светлую схему (поля и полосы прокрутки).
 */

const SHOT_DIR = 'e2e/screenshots/color-scheme'
// экраны с разными компонентами: таблицы, фильтры-списки, плашки, переключатели
const ROUTES: [route: string, heading: RegExp][] = [
  ['/#/dashboard', /Дашборд цикла/],
  ['/#/notifications', /Уведомления/],
  ['/#/admin/users', /Пользователи и роли/],
  ['/#/admin/rights', /Права доступа/],
]

test.use({ colorScheme: 'dark' })

/** «rgb(r, g, b)» → каждый канал ≥ 200 — светлый фон */
async function assertLightBg(locator: { evaluate: (fn: (el: HTMLElement) => string) => Promise<string> }, what: string) {
  const bg = await locator.evaluate((el) => getComputedStyle(el).backgroundColor)
  const channels = (bg.match(/\d+/g) || []).map(Number)
  expect(channels.length, `${what}: backgroundColor ${bg}`).toBeGreaterThanOrEqual(3)
  for (const c of channels) expect(c, `${what}: канал ${c} в ${bg}`).toBeGreaterThanOrEqual(200)
}

/** цвета всех элементов страницы — фон, текст, рамка, заливка и обводка (svg);
 *  тосты и маска загрузки таблицы исключены — исчезают по своему таймеру/анимации
 *  между снимками (маска диалога остаётся в снимке) */
function paintOf(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('*')]
    .filter((el) => !el.closest('.p-toast, .p-datatable-mask'))
    .map((el) => {
    const s = getComputedStyle(el)
    return `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').split(/\s+/).slice(0, 3).join('.')}: `
      + [s.backgroundColor, s.color, s.borderTopColor, s.fill, s.stroke].join('|')
  }))
}

/** конечные переходы (подсветка активного пункта меню, фокус) заканчиваются — иначе
 *  снимки сняты в разных кадрах одной анимации; бесконечные (спиннеры) не ждём */
function settleTransitions(page: Page) {
  return page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))))
}

/** на той же странице: светлая тема → тёмная — цвета элементов не меняются */
async function expectThemeIndependent(page: Page, what: string) {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForLoadState('networkidle')
  // данные дочитаны: маска загрузки таблицы ушла — между снимками DOM один и тот же
  await expect(page.locator('.p-datatable-mask')).toHaveCount(0)
  await settleTransitions(page)
  const light = await paintOf(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => new Promise<void>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  await settleTransitions(page)
  const dark = await paintOf(page)
  expect(dark.length, `${what}: число элементов при смене темы`).toBe(light.length)
  // имя элемента — «tag.class…» до двоеточия, дальше цвета
  const changed = dark.flatMap((paint, i) => (paint !== light[i] ? [paint.split(': ')[0]] : []))
  expect(changed.slice(0, 5), `${what}: элементы, меняющие цвет по теме ОС`).toEqual([])
}

test('тёмная тема ОС: интерфейс не меняется — страница, таблица и диалог светлые', async ({ page }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, USERS.admin)

  for (const [route, heading] of ROUTES) {
    await page.goto(route)
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
    await assertLightBg(page.locator('body'), `фон страницы на ${route}`)
    await expectThemeIndependent(page, route)
  }

  // шапка таблицы-журнала и диалог — светлые; диалог «Новый цикл» открывается без
  // изменения данных
  await page.goto('/#/notifications')
  await assertLightBg(page.locator('[data-testid="notifications-table"] .p-datatable-thead th').first(),
    'фон таблицы уведомлений')
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: 'Новый цикл' }).click()
  const dialog = page.locator('.p-dialog')
  await expect(dialog).toBeVisible()
  await assertLightBg(dialog, 'фон диалога')
  await expectThemeIndependent(page, 'диалог «Новый цикл»')

  // корень документа объявляет светлую схему: поля и полосы прокрутки светлые
  const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  expect(scheme).toBe('light')

  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-dark-os.png` })
})

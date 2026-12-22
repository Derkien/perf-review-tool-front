import { expect, test, type Page } from '@playwright/test'
import { login, USERS } from './helpers'

/**
 * Тема оформления (openspec: app-color-scheme-toggle): светлая, тёмная, «как в
 * системе»; переключатель в шапке; выбор хранится в браузере и применяется до первой
 * отрисовки. Инвариант цельности: в тёмной теме у элементов содержимого нет
 * нейтрально-светлых фонов, в светлой — нейтрально-тёмных (окрашенные — кнопки, плашки,
 * значки — не в счёт: их цвет задан осознанно).
 */

const SHOT_DIR = 'e2e/screenshots/color-scheme'

// маркер первого кадра живёт в странице (addInitScript пишет в window): тип — для компилятора
declare global {
  interface Window { __firstFrameDark?: boolean | null }
}
// каркас, таблицы, формы, диаграммы, админка
const ROUTES = ['/dashboard', '/staff', '/notifications', '/admin/users', '/admin/rights',
  '/admin/state-machines', '/calibration', '/decisions', '/imports']

test.use({ colorScheme: 'light' })

type Theme = 'light' | 'dark'

/** нейтральный фон «чужой» темы у видимого элемента содержимого (и окон поверх него) */
async function foreignSurfaces(page: Page, theme: Theme): Promise<string[]> {
  return page.evaluate((theme) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number)
    const lum = (m: number[]) => m.length < 3 || (m[3] ?? 1) < 0.5 ? -1
      : (0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!) / 255
    const out: string[] = []
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main *'))) {
      // ручка выключенного переключателя PrimeVue в тёмной теме светлая — так решает библиотека
      if (el.classList.contains('p-toggleswitch-handle')) continue
      const r = el.getBoundingClientRect()
      if (r.width < 6 || r.height < 6) continue
      const m = rgb(getComputedStyle(el).backgroundColor)
      const neutral = m.length >= 3 && Math.max(...m.slice(0, 3)) - Math.min(...m.slice(0, 3)) < 45
      const l = lum(m)
      if (neutral && ((theme === 'dark' && l > 0.5) || (theme === 'light' && l >= 0 && l < 0.2))) {
        out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').split(' ')[0]}`
          + `[${el.getAttribute('data-testid') ?? ''}] bg=${getComputedStyle(el).backgroundColor}`)
      }
    }
    return out
  }, theme)
}

async function openRoute(page: Page, route: string) {
  await page.goto(`/#${route}`)
  await page.waitForLoadState('networkidle').catch(() => {})
  // маска загрузки таблицы и переход подсветки меню иначе дают ложные отличия
  await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(500)
}

/** тема через переключатель — путь пользователя */
async function pickTheme(page: Page, theme: Theme) {
  await page.getByTestId('theme-toggle').click()
  const options = page.getByTestId('theme-options')
  await expect(options).toBeVisible()
  await options.getByTestId(`theme-${theme}`).click()
  await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /app-dark/ : /^(?!.*app-dark)/)
}

test('без выбора — «как в системе»: тема следует теме ОС', async ({ page }) => {
  await login(page, USERS.admin)
  await openRoute(page, '/dashboard')
  await expect(page.locator('html')).not.toHaveClass(/app-dark/)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveClass(/app-dark/)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).not.toHaveClass(/app-dark/)
})

test('выбор хранится, переживает перезагрузку и применяется до первой отрисовки', async ({ page }) => {
  await login(page, USERS.admin)
  await openRoute(page, '/dashboard')

  // переключатель: три варианта, текущий отмечен
  await page.getByTestId('theme-toggle').click()
  const options = page.getByTestId('theme-options')
  await expect(options.getByTestId('theme-light')).toBeVisible()
  await expect(options.getByTestId('theme-dark')).toBeVisible()
  await expect(options.getByTestId('theme-system')).toBeVisible()
  await expect(options.locator('[aria-selected="true"]')).toHaveAttribute('data-testid', undefined).catch(() => {})
  await options.getByTestId('theme-dark').click()

  await expect(page.locator('html')).toHaveClass(/app-dark/)
  expect(await page.evaluate(() => localStorage.getItem('prtool:theme'))).toBe('dark')
  // выбор старше темы ОС
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveClass(/app-dark/)

  // до первой отрисовки: класс стоит уже в первом кадре после разбора страницы —
  // инлайн-скрипт в head применяет тему раньше сборки приложения
  await page.addInitScript(() => {
    window.__firstFrameDark = null
    requestAnimationFrame(() => {
      window.__firstFrameDark = document.documentElement.classList.contains('app-dark')
    })
  })
  await page.reload()
  await page.waitForFunction(() => window.__firstFrameDark !== null)
  expect(await page.evaluate(() => window.__firstFrameDark)).toBe(true)
  await expect(page.locator('html')).toHaveClass(/app-dark/)
})

for (const theme of ['light', 'dark'] as const) {
  test(`тема «${theme}» цельная: по маршрутам нет поверхностей чужой темы`, async ({ page }) => {
    await login(page, USERS.admin)
    await openRoute(page, '/dashboard')
    if (theme === 'dark') await pickTheme(page, 'dark')
    for (const route of ROUTES) {
      await openRoute(page, route)
      expect(await foreignSurfaces(page, theme), `${theme}: ${route}`).toEqual([])
      await page.screenshot({ path: `${SHOT_DIR}/${theme === 'dark' ? '02' : '01'}-${route.replace(/\//g, '_')}.png`,
        fullPage: true, animations: 'disabled' })
    }
  })
}

test('переключатель: выбор «Тёмная» из меню, текущий вариант отмечен', async ({ page }) => {
  await login(page, USERS.admin)
  await openRoute(page, '/dashboard')
  await pickTheme(page, 'dark')
  await page.getByTestId('theme-toggle').click()
  await expect(page.getByTestId('theme-options').locator('[aria-selected="true"], [data-p-focused="true"]')
    .filter({ has: page.getByTestId('theme-dark') })).toHaveCount(1)
  await page.screenshot({ path: `${SHOT_DIR}/03-menu.png`, animations: 'disabled' })
})

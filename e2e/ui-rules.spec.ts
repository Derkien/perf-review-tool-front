import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { login, USERS } from './helpers'

/**
 * Гон правил интерфейса (openspec: ui-rules-guard) — «поставь guard, чтобы больше такого
 * не было» (заказчик 20.12):
 *  - «Раздел — одна таблица»: две таблицы на одной странице — «дикая простыня»;
 *    вторая информация — вкладкой или отдельным разделом;
 *  - «Действия строки — значки»: в колонке «Действия» нет текста;
 *  - «Скачать таблицу — у каждой таблицы»: у таблицы вне окон есть кнопка выгрузки;
 *  - «Кнопка „наверх“»: длинная страница возвращается к началу одной кнопкой.
 * Обходит маршруты под администратором; таблицы в окнах (диалоги, панели) не в счёт —
 * они телепортируются в body.
 */

/** действие, текст в колонке действий и маршрут — для отчёта о нарушении */
type Offence = { route: string; table: string; text: string }

const SHOT_DIR = 'e2e/screenshots/ui-rules'

/** маршруты-разделы: каждый несёт одну информацию */
const ROUTES = [
  '/dashboard', '/staff', '/notifications', '/errors', '/errors?tab=delivery',
  '/calibration', '/decisions', '/nominations', '/imports', '/assessments', '/my-review',
  '/imports/staff', '/imports/traffic', '/admin/positions', '/admin/amt',
  '/admin/users', '/admin/rights', '/admin/org-scheme', '/admin/org-structure',
  '/admin/settings', '/admin/rules', '/admin/schemas', '/admin/types', '/admin/dictionaries',
  '/admin/schemas-coverage', '/admin/assessors', '/admin/reassessment',
  '/admin/assessment-sessions', '/admin/assignments', '/admin/transitions-journal',
  '/admin/state-machines', '/admin/activity', '/admin/audit', '/admin/incoming',
  '/admin/hr-decisions', '/admin/notifications', '/admin/notification-kinds', '/admin/outbox',
]

async function open(page: Page, route: string) {
  await page.goto(`/#${route}`)
  await page.waitForLoadState('networkidle').catch(() => {})
  // маска загрузки таблицы — иначе пустая таблица не успела собраться
  await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(300)
}

/** видимые таблицы содержимого: в main (окна телепортируются в body) */
const tables = (page: Page) => page.locator('main .p-datatable:visible')

/** подпись у кнопки или ссылки в колонке «Действия» видимых таблиц — нарушение:
 *  действие строки — значок с подсказкой. Прочерк и пометки строки (например, «это вы»)
 *  — не действие, не считаются */
async function actionTexts(page: Page): Promise<{ table: string; text: string }[]> {
  return page.evaluate(() => {
    const out: { table: string; text: string }[] = []
    for (const table of Array.from(document.querySelectorAll<HTMLElement>('main .p-datatable'))) {
      // скрытая панель раздела (TabPanel соседа живёт в DOM) — не видна, не проверяется
      if (table.offsetParent === null && getComputedStyle(table).position !== 'fixed') continue
      const testid = table.closest('[data-testid]')?.getAttribute('data-testid') ?? table.className
      const heads = Array.from(table.querySelectorAll<HTMLElement>('thead th'))
      const index = heads.findIndex((th) => th.innerText.trim() === 'Действия')
      if (index < 0) continue
      for (const row of Array.from(table.querySelectorAll<HTMLElement>('tbody tr'))) {
        const cell = row.querySelectorAll<HTMLTableCellElement>("td")[index]
        // строка-группа или раскрытие без ячеек колонок — не строка данных
        if (!cell || cell.colSpan > 1) continue
        for (const control of Array.from(cell.querySelectorAll<HTMLElement>('button, a, [role="button"]'))) {
          const text = control.innerText.trim()
          if (text) out.push({ table: testid, text })
        }
      }
    }
    return out
  })
}

/** таблица без видимой кнопки «Скачать таблицу» — нарушение: выгрузка есть у каждой
 *  таблицы данных (ui-rules-guard); видимость — как у actionTexts (вкладки соседей) */
async function missingExport(page: Page): Promise<{ table: string }[]> {
  return page.evaluate(() => {
    const out: { table: string }[] = []
    for (const table of Array.from(document.querySelectorAll<HTMLElement>('main .p-datatable'))) {
      // скрытая панель раздела (TabPanel соседа живёт в DOM) — не видна, не проверяется
      if (table.offsetParent === null && getComputedStyle(table).position !== 'fixed') continue
      const root = table.closest<HTMLElement>('.app-table')
      if (!root?.querySelector('[data-testid="table-export"]')) {
        out.push({ table: root?.getAttribute('data-testid') ?? table.className })
      }
    }
    return out
  })
}

test.describe('гон правил интерфейса (ui-rules-guard)', () => {
  test.beforeAll(() => { mkdirSync(SHOT_DIR, { recursive: true }) })

  test('раздел — одна таблица; в колонке «Действия» — значки; у каждой таблицы «Скачать таблицу»', async ({ page }) => {
    await login(page, USERS.admin)
    const manyTables: string[] = []
    const actionsText: Offence[] = []
    const noExport: { route: string; table: string }[] = []
    let checked = 0
    for (const route of ROUTES) {
      await open(page, route)
      const count = await tables(page).count()
      // гон не пустой: таблица на маршруте вообще встречается
      checked += count
      if (count > 1) manyTables.push(`${route}: ${count}`)
      for (const offence of await actionTexts(page)) actionsText.push({ route, ...offence })
      for (const miss of await missingExport(page)) noExport.push({ route, ...miss })
    }
    expect(checked, 'гон обошёл таблицы').toBeGreaterThan(10)
    expect(manyTables, 'раздел — одна таблица (вторая информация — вкладкой или отдельным разделом)')
      .toEqual([])
    expect(actionsText, 'в колонке действий — значки, не текст').toEqual([])
    expect(noExport, 'у каждой таблицы — «Скачать таблицу» (маршрут и таблица в списке)')
      .toEqual([])
  })

  test('карточка пакета: на каждой вкладке одна таблица', async ({ page }) => {
    // маршруты с вкладками: открытая вкладка — одна таблица, остальные не собраны (lazy)
    await login(page, USERS.admin)
    await open(page, '/admin/incoming')
    // список пакетов всегда непустой (пакеты собирает демо-сид); скип здесь — тихий no-op
    const link = page.locator('[data-testid^="incoming-open-"]').first()
    await link.waitFor()
    await link.click()
    const card = page.getByTestId('incoming-card')
    await card.waitFor()
    // последним в списке может оказаться пакет, применённый без событий (например, светофор):
    // тогда вместо блока событий — пометка «последствия не записаны»
    const events: [string, Locator[]][] = [['События и решения', [card.getByTestId('batch-hr-events'),
                                                                   card.getByTestId('incoming-card-untracked')]],
                                           ['Журнал переходов', [card.getByTestId('batch-journal')]],
                                           ['Аудит', [card.getByTestId('batch-audit')]]]
    for (const [title, targets] of events) {
      await card.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) }).click()
      await expect(targets[0]!.or(targets[1] ?? targets[0]!).first()).toBeVisible()
      expect(await tables(page).count(), `вкладка «${title}»: таблиц на странице`).toBeLessThanOrEqual(1)
      expect(await actionTexts(page), `вкладка «${title}»`).toEqual([])
    }
  })

  test('кнопка «наверх»: прокрученная страница возвращается к началу', async ({ page }) => {
    await login(page, USERS.admin)
    // страница заведомо длиннее порога (400 px): реестр заданий с несколькими десятками строк
    await open(page, '/admin/assignments')
    const top = page.getByTestId('scroll-top')
    await expect(top).toHaveCount(0) // в начале страницы кнопки нет
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    expect(await page.evaluate(() => window.scrollY), 'страница прокручивается').toBeGreaterThan(400)
    await expect(top).toBeVisible()
    await top.click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(4)
    await expect(top).toHaveCount(0)
  })
})

import { expect, test, type Page, type Response } from '@playwright/test'
import { login, USERS } from './helpers'
import { CalibrationListPage } from './pages/CalibrationListPage'
import { ImportsPage } from './pages/ImportsPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Гвард шаблонов импорта (К5, К11 — заказчик 23.12: «скачать шаблон с примерами → загрузить,
 * как во всех импортах. Плюс аудит всех импортов на это правило + гвард»). Тур по всем входам
 * импорта: у входа с шаблоном клик по кнопке получает файл XLSX от эндпоинта шаблона —
 * «клик → уходящий запрос», не эмит. Входы без кнопки объявлены причиной и проверены
 * отсутствием кнопки: гон без тихих пропусков. Контракт самого файла — на стороне api
 * (tests/test_import_templates.py), здесь только проводка кнопки до ответа.
 */

const XLSX = 'spreadsheetml'

/** типы страницы «Импорт данных» с шаблоном; кнопка шаблона у всех типов — одна (testid от staff) */
const IMPORTS_WITH_TEMPLATE = ['staff', 'amt', 'amt-bands']
/** типы страницы «Импорт данных» без кнопки шаблона → причина; объявленные исключения,
 *  добиваются change import-templates-coverage */
const IMPORTS_WITHOUT_TEMPLATE: Record<string, string> = {
  traffic: 'файл внешней системы (Traffic Masterfile)',
  efficiency: 'файл внешней системы (PersonalEfficiency)',
  history: 'файл внешней системы (MasterFile final)',
}

const isCall = (method: string, endpoint: string) => (r: Response) =>
  r.request().method() === method && new URL(r.url()).pathname.endsWith(endpoint)

/** клик по кнопке → ответ эндпоинта: 200 и XLSX */
async function xlsxOnCall(page: Page, button: string, method: string, endpoint: string): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse(isCall(method, endpoint)),
    page.getByTestId(button).click(),
  ])
  expect(response.status(), `${method} ${endpoint}`).toBe(200)
  expect(response.headers()['content-type']).toContain(XLSX)
  return response
}

test.describe('шаблоны импорта — у каждого входа «скачать шаблон → загрузить» (К5, К11)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin)
  })

  test('страница «Импорт данных»: у типов с шаблоном кнопка скачивает XLSX; типы без шаблона — объявлены причиной', async ({ page }) => {
    const imports = new ImportsPage(page)
    for (const type of IMPORTS_WITH_TEMPLATE) {
      await imports.open(type)
      await xlsxOnCall(page, 'import-staff-template', 'GET', `/imports/${type}/template`)
    }
    // гон без тихих пропусков: входы без кнопки — отсутствием кнопки и причиной в отчёте
    const declared: string[] = []
    for (const [type, reason] of Object.entries(IMPORTS_WITHOUT_TEMPLATE)) {
      await imports.open(type)
      await expect(page.getByTestId('imports-title')).toBeVisible()
      await expect(page.getByTestId('import-staff-template'), `тип ${type}`).toHaveCount(0)
      declared.push(`${type}: ${reason}`)
    }
    expect(declared).toHaveLength(Object.keys(IMPORTS_WITHOUT_TEMPLATE).length)
    test.info().annotations.push({ type: 'входы без шаблона (объявленные исключения)', description: declared.join('; ') })
  })

  test('матрицы компетенций: «Шаблон схемы» скачивает XLSX', async ({ page }) => {
    await new SchemasPage(page).open()
    await xlsxOnCall(page, 'schema-template', 'GET', '/competencies/schemas/template')
  })

  test('реестр калибровок: «Шаблон ответов AI» скачивает XLSX; «Шаблон с данными» появляется при выборе цикла и уходит с id цикла; шаблон «как есть» — импорт без записей', async ({ page }) => {
    await new CalibrationListPage(page).open()
    // без выбранного цикла «Шаблона с данными» нет (Ф8)
    await expect(page.getByTestId('calibration-ai-export')).toHaveCount(0)
    const template = await xlsxOnCall(page, 'calibration-ai-template', 'GET', '/calibration/ai/template')

    await page.getByTestId('calibration-cycle-filter').click()
    await page.getByRole('option').first().click()
    await expect(page.getByTestId('calibration-ai-export')).toBeVisible()
    const pack = await xlsxOnCall(page, 'calibration-ai-export', 'POST', '/calibration/ai/export')
    const cycleId = Number(new URL(pack.url()).searchParams.get('cycle_id'))
    expect(cycleId).toBeGreaterThan(0)

    // строки-примеры шаблона — вымышленные: импортировано 0, две конфликтные строки
    const [imported] = await Promise.all([
      page.waitForResponse(isCall('POST', '/calibration/ai/import')),
      page.locator('[data-testid="calibration-ai-import"] input').setInputFiles({
        name: 'ai-answers-template.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await template.body(),
      }),
    ])
    expect(imported.status(), 'импорт шаблона «как есть»').toBe(200)
    // импорт ложится на самый поздний активный цикл — какой цикл выбран в фильтре, не влияет
    // (названо в листе «Как заполнять»; привязка к выбранному циклу — предложение
    // ai-answers-import-scope, ждёт решения заказчика)
    const body = await imported.json() as { cycle_id: number; imported: number; conflicts: { error: string }[] }
    expect(body.cycle_id).toBeGreaterThan(0)
    expect(body).toMatchObject({
      imported: 0,
      conflicts: [{ error: 'сотрудник не найден: 900000001' }, { error: 'сотрудник не найден: 900000002' }],
    })
    await expect(page.getByText('AI-ответы: 0 импортировано, конфликтов 2')).toBeVisible()
  })
})

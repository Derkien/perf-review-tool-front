import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { adminAuth, login, USERS, type Auth } from './helpers'
import { ImportsPage } from './pages/ImportsPage'

/**
 * Импорт как quality gate (change external-hr-events, доработка по приёмке 20.12) — путь
 * заказчика: «файл загрузили — видим черновик… какие действия произойдут… жмём
 * применить… есть ошибки — выгрузить». Загрузка ничего не меняет; применяет только
 * «Применить» в черновике и только после подтверждения. Ошибки проверки названы до
 * применения строкой файла и выгружаются файлом; исправленный файл заменяет черновик;
 * ненужный черновик удаляется. Применять нечего (каждая строка с ошибкой) — черновик
 * не готов, «Применить» закрыт.
 *
 * Мир стенда почти не меняется: кадровые книги не применяются (черновик удаляется);
 * единственный применённый пакет — светофор за давний месяц (2020-01), который никто
 * не читает: строка знакомого сотрудника применится, незнакомая будет пропущена.
 */
const SHOT_DIR = 'e2e/screenshots/import-quality-gate'
const shot = (page: Page, name: string) =>
  page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
const toast = (page: Page) => page.locator('.p-toast')
/** знакомое ФИО фикстуры светофора — действующий сотрудник демо-мира */
const KNOWN = 'Гриценко Ольга'

type Batch = { id: number; status: string; status_label: string; replace_of: number | null }

async function batch(r: APIRequestContext, auth: Auth, id: number): Promise<Batch | null> {
  const resp = await r.get(`/api/v1/imports/${id}`, { headers: auth })
  return resp.status() === 200 ? (await resp.json()) as Batch : null
}

/** id пакета из адреса страницы (?draft=N) */
const openedId = (page: Page) => Number(new URL(page.url()).hash.split('draft=')[1])

test.describe('Импорт данных — quality gate', () => {
  test.beforeAll(() => mkdirSync(SHOT_DIR, { recursive: true }))

  test('книга с ошибкой: применять нечего — «Применить» закрыт, черновик называет строку файла и причину, ошибки выгружаются; исправленный файл заменяет черновик; черновик удаляется',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      await imports.open()
      const id = await imports.preview('Кадровая матрица', 'staff-qg-bad-grade.xlsx')
      // проверочный барьер: загрузка создала черновик, в системе ничего не изменилось
      expect((await batch(request, auth, id))!.status).toBe('draft')
      await expect(imports.verdict)
        .toHaveText('Не готов к применению: ошибок проверки — 1. Исправьте файл и загрузите заново — этот черновик заменится.')
      await expect(page.getByTestId('import-status')).toHaveText('Черновик')
      // неготовый черновик открывается на проверке: строка файла, кого касается, причина
      const conflicts = page.getByTestId('import-conflicts')
      await expect(conflicts).toContainText('Строка')
      await expect(conflicts).toContainText('Тестовый Кадр')
      await expect(conflicts).toContainText('неизвестный грейд')
      await expect(conflicts.getByRole('row', { name: /Тестовый Кадр/ })).toContainText('2')  // 2-я строка файла
      await shot(page, '01-draft-with-errors')
      // применять нечего — кнопка закрыта и на вкладке последствий
      await imports.openImpact()
      await expect(page.getByTestId('import-impact-note'))
        .toContainText('Применение создаст и обновит сотрудников по файлу')
      await expect(page.getByTestId('import-apply')).toBeDisabled()
      await shot(page, '02-what-changes')

      // «выгрузить эти ошибки» — xlsx с именем пакета
      await page.getByRole('tab', { name: 'Проверка' }).click()
      const [download] = await Promise.all([page.waitForEvent('download'),
        page.getByTestId('import-errors-file').click()])
      expect(download.suggestedFilename()).toBe(`errors-${id}.xlsx`)

      // распознанные строки — на вкладке «Данные»: колонки с подписями, строка помечена
      await page.getByRole('tab', { name: 'Данные' }).click()
      const rows = page.getByTestId('import-rows')
      await expect(rows.getByRole('columnheader')).toHaveText(['Строка', 'ФИО', 'Email', 'Должность',
        'Грейд', 'Подразделение', 'Лин. руководитель', 'Функц. руководитель'])
      await expect(rows).toContainText('import-qg@example.com')
      await expect(rows.locator('.row-mark')).toHaveText('пропущена')
      await shot(page, '02b-data-marked')

      // исправленный файл заменяет черновик: прежний поглощён, новый помнит, что заменил
      await page.locator('.draft-actions input[type="file"]')
        .setInputFiles('e2e/fixtures/staff-qg-ok.xlsx')
      await expect(page.locator(`[data-testid="import-panel-${id}"]`)).toHaveCount(0)
      const fixedId = openedId(page)
      expect(fixedId).not.toBe(id)
      await expect(page.getByTestId('import-draft-meta')).toContainText(`заменил черновик #${id}`)
      await expect(imports.verdict).toHaveText('Проверка пройдена: строк — 1, ошибок нет.')
      await expect(page.getByTestId('import-apply')).toBeEnabled()
      expect(await batch(request, auth, id)).toBeNull()
      expect((await batch(request, auth, fixedId))!.replace_of).toBe(id)

      // удаление — модалкой; черновика нет ни на экране, ни на сервере
      await page.getByTestId('import-delete').click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText(`Удалить черновик #${fixedId}?`)
      const [deleting] = await Promise.all([
        page.waitForRequest((r) => r.method() === 'DELETE' && r.url().endsWith(`/imports/${fixedId}`)),
        dialog.getByRole('button', { name: 'Удалить' }).click(),
      ])
      expect((await deleting.response())!.status()).toBe(200)
      await expect(toast(page)).toContainText('Черновик удалён')
      await expect(page.locator('[data-testid^="import-panel-"]')).toHaveCount(0)
      expect(await batch(request, auth, fixedId)).toBeNull()
      await shot(page, '03-draft-deleted')
    })

  test('светофор со знакомым и незнакомым ФИО: пропущенная строка названа до применения; применяется после подтверждения, в истории — сколько применено',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      // мир спека: знакомое ФИО фикстуры — действующий сотрудник демо-мира (иначе строка
      // не сопоставится и применять будет нечего — причина названа, а не «0 из 2»)
      const staff = await (await request.get('/api/v1/staff/employees?active=true', { headers: auth }))
        .json() as { full_name: string }[]
      expect(staff.some((e) => e.full_name === KNOWN), `${KNOWN} — действующий сотрудник демо-мира`)
        .toBe(true)
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      await imports.open()
      await page.locator('.upload-row .p-select').click()
      await page.getByRole('option', { name: 'Светофор' }).click()
      await page.getByTestId('import-month').fill('2020-01')
      await page.locator('.upload-row input[type="file"]')
        .setInputFiles('e2e/fixtures/traffic-qg-mixed-2020-01.xlsx')
      await expect(imports.verdict).toBeVisible()
      const id = openedId(page)
      expect((await batch(request, auth, id))!.status).toBe('draft')
      await expect(imports.verdict)
        .toHaveText('Готов к применению: будет применено 1 из 2 строк, пропущено 1 — причины на вкладке «Проверка».')
      const conflicts = page.getByTestId('import-conflicts')
      await expect(conflicts).toContainText('Нет Таков Раз')
      await expect(conflicts).toContainText('сотрудник не найден по ФИО')
      await expect(conflicts.getByRole('row', { name: /Нет Таков Раз/ })).toContainText('3')  // 3-я строка файла
      // на «Данных» незнакомая строка помечена пропущенной, знакомая — без пометки
      await page.getByRole('tab', { name: 'Данные' }).click()
      const marked = page.getByTestId('import-rows').locator('.row-mark')
      await expect(marked).toHaveCount(1)
      await expect(marked).toHaveText('пропущена')

      // барьер: модалка называет, что применится и что пакет не откатывается; отмена ничего не применяет
      await page.getByTestId('import-apply').click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('Применить пакет — Светофор?')
      await expect(dialog).toContainText('Строки пакета: будет применено 1 из 2 строк, пропущено 1.')
      await expect(dialog).toContainText('После применения пакет не откатывается')
      await shot(page, '04-apply-barrier')
      await dialog.getByRole('button', { name: 'Отмена' }).click()
      await expect(dialog).toHaveCount(0)
      expect((await batch(request, auth, id))!.status).toBe('draft')

      const applying = await imports.apply()
      expect((await (await applying).response())!.status()).toBe(200)
      await expect(page.getByTestId('import-status')).toHaveText('Применён')
      await expect(imports.verdict)
        .toHaveText('Пакет применён: применено 1 из 2 строк, пропущено 1 — причины на вкладке «Проверка», файл ошибок — кнопкой там же.')
      await expect(toast(page)).toContainText('Пакет применён')
      // применённый пакет — без действий: повторно применить или удалить нельзя
      await expect(page.getByTestId('import-apply')).toHaveCount(0)
      await expect(page.getByTestId('import-delete')).toHaveCount(0)
      await shot(page, '05-applied')

      // история — вторая вкладка страницы: статус словами, применено из скольких; пакет открывается значком
      await page.getByRole('tab', { name: 'История импортов' }).click()
      await expect(page).toHaveURL(/tab=history/)
      const line = page.locator('[data-testid="imports-history"] tr', { has: page.getByTestId(`import-open-${id}`) })
      await expect(line).toContainText('Применён')
      await expect(line).toContainText('1/2')
      await expect(line).toContainText('пропущено 1')
      await page.getByTestId(`import-open-${id}`).click()
      await expect(page).toHaveURL(new RegExp(`draft=${id}`))
      await expect(page.getByTestId('import-status')).toHaveText('Применён')
      await shot(page, '06-history-and-applied')
    })

  test('неразобранный файл — отказ с причиной, черновика нет; черновик открывается по прямой ссылке и закрывается',
    async ({ page }) => {
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      await imports.open()
      await page.locator('.upload-row .p-select').click()
      await page.getByRole('option', { name: 'Эффективность' }).click()
      await page.locator('.upload-row input[type="file"]')
        .setInputFiles({ name: 'broken-e2e.xlsx', mimeType: 'application/octet-stream',
                         buffer: Buffer.from('this is not a spreadsheet at all') })
      await expect(toast(page)).toContainText('не удалось разобрать файл')
      await expect(page.locator('[data-testid^="import-panel-"]')).toHaveCount(0)
      // файл остаётся выбранным — проверку можно повторить другим файлом; «наверх» — на месте
      await expect(page.getByTestId('import-check')).toBeVisible()
      await shot(page, '07-unparseable')

      // прямая ссылка на пакет из истории: открывается без переходов по странице
      const last = await page.evaluate(async () => {
        const token = localStorage.getItem('token')
        const r = await fetch('/api/v1/imports', { headers: { Authorization: `Bearer ${token}` } })
        return ((await r.json()) as { id: number }[])[0]!.id
      })
      await page.goto('about:blank')
      await page.goto(`/#/imports?draft=${last}`)
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()
      await page.getByTestId('import-draft-close').click()
      await expect(page.locator('[data-testid^="import-panel-"]')).toHaveCount(0)
    })
})

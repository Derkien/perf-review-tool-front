import { mkdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { adminAuth, login, USERS, type Auth } from './helpers'
import { ImportsPage } from './pages/ImportsPage'

/**
 * Импорт данных — мастер и quality gate (change external-hr-events, доработка 20.12) — путь
 * заказчика: хаб направлений → страница направления → файл проверяется → мастер: проверка →
 * настройки → что изменится → применение → результат. Пакет применяется только целиком:
 * строка с ошибкой не пропускается, пока ошибки не устранены (в файле или в справочнике —
 * прямо из списка ошибок); применение — после подтверждения и необратимо. Ошибки названы
 * строкой файла и выгружаются; исправленный файл заменяет черновик; ненужный черновик
 * удаляется; черновик продолжается из списка направления.
 *
 * Мир стенда почти не меняется: кадровые книги не применяются (черновики удаляются,
 * справочная должность — тоже); единственный применённый пакет — светофор за давний месяц
 * (2020-01), который никто не читает.
 */
const SHOT_DIR = 'e2e/screenshots/import-quality-gate'
const shot = (page: Page, name: string) =>
  page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
const toast = (page: Page) => page.locator('.p-toast')
/** знакомое ФИО фикстуры светофора — действующий сотрудник демо-мира */
const KNOWN = 'Гриценко Ольга'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type Batch = { id: number; status: string; status_label: string; replace_of: number | null }

async function batch(r: APIRequestContext, auth: Auth, id: number): Promise<Batch | null> {
  const resp = await r.get(`/api/v1/imports/${id}`, { headers: auth })
  return resp.status() === 200 ? (await resp.json()) as Batch : null
}

/** ступени мастера (PrimeVue Stepper) */
const steps = (page: Page) => page.locator('[data-pc-name="step"]')
const NOT_READY = 'Не готов к применению: строк с ошибками — 1. Пакет применяется только '
  + 'целиком: исправьте ошибки ниже — в файле или в справочниках — и продолжите.'

test.describe('Импорт данных — мастер и quality gate', () => {
  test.beforeAll(() => mkdirSync(SHOT_DIR, { recursive: true }))

  test('хаб направлений: каждое — своя страница; «назад» со страницы называет место, куда ведёт',
    async ({ page }) => {
      await login(page, USERS.admin)
      await page.goto('/#/imports')
      await expect(page.getByRole('heading', { name: 'Импорт данных' })).toBeVisible()
      const table = page.getByTestId('imports-directions')
      await expect(table).toContainText('Кадровая матрица')
      await expect(table).toContainText('Что загружает')
      await expect(page.getByTestId('import-direction-staff')).toHaveAttribute('href', '#/imports/staff')
      await expect(page.getByTestId('imports-directions-q')).toBeVisible()
      await shot(page, '00-hub')
      await page.getByTestId('import-direction-staff').click()
      await expect(page).toHaveURL(/\/imports\/staff$/)
      await expect(page.getByTestId('import-direction-title')).toHaveText('Кадровая матрица')
      await expect(page.getByTestId('import-direction-lead')).toContainText('Сотрудники')
      await expect(page.getByTestId('import-direction-back')).toContainText('К импорту данных')
      await expect(page.getByRole('tab', { name: /Черновики/ })).toBeVisible()
      await shot(page, '00b-direction')
    })

  test('книга с ошибкой: пакет не готов — ошибки названы строкой, значением и причиной, выгружаются; должность вне справочника добавляется из списка ошибок — пакет перепроверяется без файла; исправленный файл заменяет черновик; настройки → обзор → удаление',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      const id = await imports.preview('Кадровая матрица', 'staff-qg-bad-grade.xlsx')
      // проверочный барьер: загрузка создала черновик, в системе ничего не изменилось
      expect((await batch(request, auth, id))!.status).toBe('draft')
      await expect(imports.verdict).toHaveText(NOT_READY)
      await expect(page.getByTestId('import-status')).toHaveText('Черновик')
      // ступени дальше проверки закрыты; применение недоступно
      await expect(steps(page)).toHaveCount(4)
      await expect(steps(page).nth(1)).toHaveAttribute('data-p-disabled', 'true')
      await expect(page.getByTestId('import-check-next')).toBeDisabled()
      const conflicts = page.getByTestId('import-conflicts')
      await expect(conflicts).toContainText('Строка')
      await expect(conflicts).toContainText('Тестовый Кадр')
      await expect(conflicts).toContainText('Кривой грейд')
      await expect(conflicts).toContainText('неизвестный грейд')
      await expect(conflicts.getByRole('row', { name: /Тестовый Кадр/ })).toContainText('2')  // 2-я строка файла
      await shot(page, '01-draft-with-errors')
      // «Скачать ошибки» — xlsx с именем пакета
      const [download] = await Promise.all([page.waitForEvent('download'),
        page.getByTestId('import-errors-file').click()])
      expect(download.suggestedFilename()).toBe(`errors-${id}.xlsx`)
      // распознанные строки: колонки с подписями, строка с ошибкой помечена
      await page.getByRole('tab', { name: 'Распознанные строки' }).click()
      const rows = page.getByTestId('import-rows')
      await expect(rows.getByRole('columnheader')).toHaveText(['Строка', 'ФИО', 'Email', 'Должность',
        'Грейд', 'Подразделение', 'Лин. руководитель', 'Функц. руководитель'])
      await expect(rows).toContainText('import-qg@example.com')
      await expect(rows.locator('.row-mark')).toHaveText('ошибка')
      await shot(page, '02-rows-marked')
      // применение закрыто и по API: пакет целиком не готов
      const refused = await request.post(`/api/v1/imports/${id}/apply`, { headers: auth })
      expect(refused.status()).toBe(409)

      // ошибка маппинга «должность вне справочника»: справочник пополняется кнопкой в строке,
      // пакет перепроверяется без файла — и становится готовым
      const posDraft = await imports.preview('Кадровая матрица', 'staff-qg-unknown-position.xlsx')
      await expect(imports.verdict).toHaveText(NOT_READY)
      await expect(page.getByTestId('import-conflicts')).toContainText('E2E-Дизайнер интерфейсов')
      await expect(page.getByTestId('import-conflicts')).toContainText('отсутствует в справочнике должностей')
      const [createdResponse] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST'
          && r.url().endsWith('/api/v1/staff/positions')),
        page.waitForResponse((r) => r.request().method() === 'POST'
          && r.url().endsWith(`/imports/${posDraft}/recheck`)),
        page.getByTestId('import-conflict-add-position-0').click(),
      ])
      expect(createdResponse.status()).toBe(201)
      const created = (await createdResponse.json()) as { id: number }
      await expect(toast(page)).toContainText('Должность добавлена в справочник')
      await expect(imports.verdict).toHaveText('Проверка пройдена: строк — 1, ошибок нет.')
      // проверка пройдена — открылись настройки
      await expect(steps(page).nth(1)).toHaveAttribute('data-p-disabled', 'false')
      await expect(page.getByTestId('import-settings-confirm')).toBeVisible()
      await shot(page, '03-dictionary-from-errors')
      await page.getByTestId('import-delete').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
      await expect(imports.panel).toHaveCount(0)
      expect(await request.delete(`/api/v1/staff/positions/${created.id}`, { headers: auth })).toBeTruthy()

      // исправленный файл заменяет черновик: прежний поглощён, новый помнит, что заменил
      const again = await imports.preview('Кадровая матрица', 'staff-qg-bad-grade.xlsx')
      await page.locator('[data-testid="import-replace"] input[type="file"]')
        .setInputFiles('e2e/fixtures/staff-qg-ok.xlsx')
      await expect(page.locator(`[data-testid="import-panel-${again}"]`)).toHaveCount(0)
      const fixedId = Number(new URL(page.url()).hash.split('draft=')[1])
      expect(fixedId).not.toBe(again)
      await expect(page.getByTestId('import-draft-meta')).toContainText(`заменил черновик #${again}`)
      await expect(imports.verdict).toHaveText('Проверка пройдена: строк — 1, ошибок нет.')
      expect(await batch(request, auth, again)).toBeNull()
      expect((await batch(request, auth, fixedId))!.replace_of).toBe(again)
      // мастер — на настройках; обзор последствий (и применение) открывается подтверждением
      await expect(page.getByTestId('import-settings-confirm')).toBeVisible()
      await expect(page.getByTestId('import-apply')).toBeHidden()
      await page.getByTestId('import-settings-confirm').click()
      await expect(page.getByTestId('import-impact-note')).toContainText('Применение создаст и обновит сотрудников')
      await expect(page.getByTestId('changes-create')).toContainText('Создать сотрудников (1)')
      await expect(page.getByTestId('changes-create')).toContainText('import-qg@example.com')
      await expect(page.getByTestId('import-apply')).toBeEnabled()
      await shot(page, '04-review')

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
      await expect(imports.panel).toHaveCount(0)
      expect(await batch(request, auth, fixedId)).toBeNull()
      await shot(page, '05-draft-deleted')
    })

  test('светофор со знакомым и незнакомым ФИО: пакет не готов — строка названа до применения; чистый файл применяется после подтверждения, в истории — сколько применено; результат — со ссылкой на карточку пакета',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      // мир спека: знакомое ФИО фикстуры — действующий сотрудник демо-мира
      const staff = await (await request.get('/api/v1/staff/employees?active=true', { headers: auth }))
        .json() as { full_name: string }[]
      expect(staff.some((e) => e.full_name === KNOWN), `${KNOWN} — действующий сотрудник демо-мира`)
        .toBe(true)
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      await imports.open('traffic')
      await page.getByTestId('import-month').fill('2020-01')
      const id = await imports.preview('Светофор', 'traffic-qg-mixed-2020-01.xlsx')
      expect((await batch(request, auth, id))!.status).toBe('draft')
      await expect(imports.verdict).toHaveText(NOT_READY)
      const conflicts = page.getByTestId('import-conflicts')
      await expect(conflicts).toContainText('Нет Таков Раз')
      await expect(conflicts).toContainText('сотрудник не найден по ФИО')
      await expect(conflicts.getByRole('row', { name: /Нет Таков Раз/ })).toContainText('3')  // 3-я строка файла
      // на «Распознанных строках» незнакомая строка помечена ошибкой, знакомая — без пометки
      await page.getByRole('tab', { name: 'Распознанные строки' }).click()
      const marked = page.getByTestId('import-rows').locator('.row-mark')
      await expect(marked).toHaveCount(1)
      await expect(marked).toHaveText('ошибка')
      expect((await request.post(`/api/v1/imports/${id}/apply`, { headers: auth })).status()).toBe(409)

      // исправленный файл взамен: только знакомая строка — пакет готов; у направления без
      // настроек сразу обзор последствий
      const fixedId = await imports.preview('Светофор', 'traffic-qg-ok-2020-01.xlsx')
      expect((await batch(request, auth, fixedId))!.replace_of).toBe(id)
      await expect(page.getByTestId('import-status')).toHaveText('Черновик')
      await expect(page.getByTestId('import-impact-note')).toBeVisible()
      // барьер: модалка называет, что применится и что пакет не откатывается; отмена ничего не применяет
      await page.getByTestId('import-apply').click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('Применить пакет — Светофор?')
      await expect(dialog).toContainText('Строки пакета: будет применено 1 строка.')
      await expect(dialog).toContainText('После применения пакет не откатывается')
      await shot(page, '06-apply-barrier')
      await dialog.getByRole('button', { name: 'Отмена' }).click()
      await expect(dialog).toHaveCount(0)
      expect((await batch(request, auth, fixedId))!.status).toBe('draft')

      const applying = await imports.apply()
      expect((await (await applying).response())!.status()).toBe(200)
      await expect(page.getByTestId('import-status')).toHaveText('Применён')
      await expect(imports.verdict).toHaveText('Пакет применён: применено 1 строка.')
      await expect(toast(page)).toContainText('Пакет применён')
      // результат: что сделано и где посмотреть
      await expect(page.getByTestId('import-result-summary')).toContainText('Применён')
      await expect(page.getByTestId('import-result-card')).toHaveAttribute('href', `#/admin/incoming/${fixedId}`)
      // применённый пакет — без действий: повторно применить или удалить нельзя
      await expect(page.getByTestId('import-apply')).toHaveCount(0)
      await expect(page.getByTestId('import-delete')).toHaveCount(0)
      await shot(page, '07-applied')

      // пакеты — вкладка страницы направления: статус словами, применено из скольких
      await page.getByTestId('import-result-done').click()
      await expect(imports.panel).toHaveCount(0)
      await page.getByRole('tab', { name: 'Пакеты' }).click()
      await expect(page).toHaveURL(/tab=packages/)
      const line = page.locator('[data-testid="imports-history"] tr', { has: page.getByTestId(`import-open-${fixedId}`) })
      await expect(line).toContainText('Применён')
      await expect(line).toContainText('1/1')
      await shot(page, '08-packages')
    })

  test('неразобранный файл — отказ с причиной, черновика нет; черновик открывается по прямой ссылке, закрывается и продолжается из списка направления',
    async ({ page, request }) => {
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      await imports.open('efficiency')
      await page.locator('[data-testid="import-upload"] input[type="file"]')
        .setInputFiles({ name: 'broken-e2e.xlsx', mimeType: 'application/octet-stream',
          buffer: Buffer.from('this is not a spreadsheet at all') })
      await expect(toast(page)).toContainText('не удалось разобрать файл')
      await expect(imports.panel).toHaveCount(0)
      // файл остаётся выбранным — проверку можно повторить другим файлом
      await expect(page.getByTestId('import-check')).toBeVisible()
      await shot(page, '09-unparseable')

      // прямая ссылка на черновик из списка направления: открывается мастером
      const auth = await adminAuth(request)
      const made = await request.post('/api/v1/imports/staff/preview', { headers: auth,
        multipart: { file: { name: 'staff-qg-ok.xlsx', mimeType: XLSX,
                             buffer: readFileSync('e2e/fixtures/staff-qg-ok.xlsx') } } })
      expect(made.status(), await made.text()).toBe(200)
      const last = ((await made.json()) as { batch_id: number }).batch_id
      await page.goto(`/#/imports/staff?draft=${last}`)
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()
      // закрыть — к странице направления: черновик остаётся в списке, работа продолжается
      await page.getByTestId('import-draft-close').click()
      await expect(imports.panel).toHaveCount(0)
      await expect(page).toHaveURL(/\/imports\/staff$/)
      const row = page.locator('[data-testid="imports-drafts"] tr', { has: page.getByTestId(`import-open-${last}`) })
      await expect(page.getByTestId(`import-open-${last}`)).toHaveAttribute('aria-label', 'Продолжить')
      await shot(page, '10-drafts-continue')
      await page.getByTestId(`import-open-${last}`).click()
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()

      // прежний адрес мастера — редирект на страницу направления пакета
      await page.goto(`/#/imports?draft=${last}`)
      await expect(page).toHaveURL(new RegExp(`/imports/staff\\?draft=${last}`))
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()
      // мир стенда как был: черновик спека удаляется
      expect((await request.delete(`/api/v1/imports/${last}`, { headers: auth })).status()).toBe(200)
    })
})

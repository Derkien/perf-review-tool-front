import { mkdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { adminAuth, createDraft, login, USERS, type Auth } from './helpers'
import { ImportsPage } from './pages/ImportsPage'
import { IncomingPage } from './pages/IncomingPage'
import { LayoutPage } from './pages/LayoutPage'

/**
 * Импорт данных — мастер и quality gate (change external-hr-events, доработка 20.12) — путь
 * заказчика: единый раздел → страница типа импорта → файл проверяется → мастер: проверка →
 * настройки → что изменится → применение → результат. Пакет применяется только целиком:
 * строка с ошибкой не пропускается, пока ошибки не устранены (в файле или в справочнике —
 * прямо из списка ошибок); применение — после подтверждения и необратимо. Ошибки названы
 * строкой файла и выгружаются; исправленный файл заменяет черновик; ненужный черновик
 * удаляется; черновик продолжается из списка раздела.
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

type Batch = { id: number; status: string; status_label: string; replace_of: number | null
  changes?: { new_units?: string[] } | null }

async function batch(r: APIRequestContext, auth: Auth, id: number): Promise<Batch | null> {
  const resp = await r.get(`/api/v1/imports/${id}`, { headers: auth })
  return resp.status() === 200 ? (await resp.json()) as Batch : null
}

/** ступени мастера (PrimeVue Stepper) */
const steps = (page: Page) => page.locator('[data-pc-name="step"]')
const NOT_READY = 'Не готов к применению: строк файла с ошибками — 1. Пакет применяется только '
  + 'целиком: исправьте ошибки ниже — в файле или в справочниках — и продолжите.'

test.describe('Импорт данных — мастер и quality gate', () => {
  test.beforeAll(() => mkdirSync(SHOT_DIR, { recursive: true }))

  test('единый раздел: блок загрузки и одна таблица пакетов; страница типа импорта — предвыбор, возврат крошкой',
    async ({ page }) => {
      await login(page, USERS.admin)
      await page.goto('/#/imports')
      await expect(page.getByRole('heading', { name: 'Импорт данных' })).toBeVisible()
      // вкладок «Черновики»/«Пакеты» нет: пакеты всех типов импорта — одной таблицей (Н.1)
      await expect(page.getByTestId('imports-table')).toBeVisible()
      await expect(page.getByTestId('imports-type-filter')).toBeVisible()
      await expect(page.getByTestId('imports-status-filter')).toBeVisible()
      await expect(page.getByTestId('imports-type-select')).toBeVisible()
      await shot(page, '00-hub')
      await expect(page.getByTestId('imports-type-select')).toContainText('Тип импорта')
      // страница типа импорта — тот же раздел с предвыбранным типом
      await page.goto('/#/imports/staff')
      await expect(page).toHaveURL(/\/imports\/staff$/)
      await expect(page.getByTestId('imports-title')).toHaveText('Импорт данных')
      // стрелки «← к списку» нет: к перечню ведёт крошка-родитель «Импорт данных»
      const layout = new LayoutPage(page)
      await expect(layout.crumb(1)).toHaveText('Импорт данных')
      await expect(layout.crumb(2)).toHaveText('Кадровая матрица')
      await expect(await layout.crumb(2).getAttribute('href')).toBeNull()
      await shot(page, '00b-direction')
      await layout.crumb(1).click()
      await expect(page).toHaveURL(/\/imports$/)
      await expect(page.getByTestId('imports-table')).toBeVisible()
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
      // пакет перепроверяется без файла — и становится готовым. Следующий файл при открытом
      // черновике — замена через мастера (прежний поглощён), не новая проверка
      const posDraft = await imports.replace('staff-qg-unknown-position.xlsx')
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
      await expect(imports.verdict).toHaveText('Проверка пройдена: распознано строк файла — 1, ошибок нет.')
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
      // адрес страницы пакета — «адрес типа импорта / номер»
      const fixedId = Number(new URL(page.url()).hash.split('/').pop())
      expect(fixedId).not.toBe(again)
      await expect(page.getByTestId('import-draft-meta')).toContainText(`заменил черновик #${again}`)
      await expect(imports.verdict).toHaveText('Проверка пройдена: распознано строк файла — 1, ошибок нет.')
      expect(await batch(request, auth, again)).toBeNull()
      expect((await batch(request, auth, fixedId))!.replace_of).toBe(again)
      // мастер — на настройках; обзор последствий (и применение) открывается подтверждением
      await expect(page.getByTestId('import-settings-confirm')).toBeVisible()
      await expect(page.getByTestId('import-apply')).toBeHidden()
      await page.getByTestId('import-settings-confirm').click()
      await expect(page.getByTestId('import-impact-note')).toContainText('Применение создаст и обновит сотрудников')
      // обзор — плитки-сводки с числами; выбор плитки открывает одну таблицу этого типа
      await expect(page.getByTestId('changes-chip-create')).toContainText('Создать · 1')
      await expect(imports.changesTable).toContainText('import-qg@example.com')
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

  test('светофор со знакомым и незнакомым ФИО: пакет не готов — строка названа до применения; чистый файл применяется после подтверждения, в истории — сколько применено; результат — «К импорту данных», решений по событиям нет',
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

      // исправленный файл взамен — замена черновика через мастера: только знакомая строка —
      // пакет готов; у типа без настроек мастер сразу на обзоре последствий
      const fixedId = await imports.replace('traffic-qg-ok-2020-01.xlsx')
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
      // журнал переходов и аудит пакета — вкладками здесь же (то, что давал админский реестр)
      await expect(page.getByTestId('import-tracking')).toContainText('Журнал переходов')
      await expect(page.getByTestId('import-tracking')).toContainText('Аудит')
      // применённый пакет — без действий: повторно применить или удалить нельзя,
      // кнопки завершения («Готово») тоже нет — работу продолжают ссылки
      await expect(page.getByTestId('import-apply')).toHaveCount(0)
      await expect(page.getByTestId('import-delete')).toHaveCount(0)
      await expect(page.getByTestId('import-result-done')).toHaveCount(0)
      // у светофора кадровых событий нет — «Решения по кадровым событиям» в результате нет
      await expect(page.getByTestId('import-result-where')).toHaveCount(0)
      await shot(page, '07-applied')

      // «К импорту данных» — исходная страница раздела (заказчик 21.12: «не к пакетам
      // направления, а все-таки назад к импорту данных, на исходную страницу»)
      const toImports = page.getByTestId('import-result-back')
      await expect(toImports).toHaveAttribute('href', '#/imports')
      await toImports.click()
      await expect(page).toHaveURL(/\/imports\/?$/)
      await expect(imports.panel).toHaveCount(0)
      // пакеты — в единой таблице раздела (вкладок нет); применённый пакет —
      // закрытое состояние (Т12): по умолчанию спрятан, «Все» показывает
      await new IncomingPage(page).showAllStatuses()
      const line = page.locator('[data-testid="imports-table"] tr', { has: page.getByTestId(`import-open-${fixedId}`) })
      await expect(line).toContainText('Применён')
      await expect(line).toContainText('1/1')
      await shot(page, '08-packages')
    })

  test('неразобранный файл — отказ с причиной, черновика нет; черновик открывается по прямой ссылке, закрывается и продолжается из списка раздела',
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

      // прямая ссылка на черновик из списка раздела: открывается мастером
      const auth = await adminAuth(request)
      const made = await request.post('/api/v1/imports/staff/preview', { headers: auth,
        multipart: { file: { name: 'staff-qg-ok.xlsx', mimeType: XLSX,
                             buffer: readFileSync('e2e/fixtures/staff-qg-ok.xlsx') } } })
      expect(made.status(), await made.text()).toBe(200)
      const last = ((await made.json()) as { batch_id: number }).batch_id
      // прежний адрес мастера (?draft=) — редирект на страницу пакета
      await page.goto(`/#/imports/staff?draft=${last}`)
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${last}$`))
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()
      // закрыть — крошкой-родителем «Импорт данных» (Н6: раздел крошки = пункт меню,
      // крошки типа нет): черновик остаётся в единой таблице, работа продолжается оттуда
      await new LayoutPage(page).goBackToParent()
      await expect(imports.panel).toHaveCount(0)
      await expect(page).toHaveURL(/\/imports$/)
      const row = page.locator('[data-testid="imports-table"] tr', { has: page.getByTestId(`import-open-${last}`) })
      await expect(page.getByTestId(`import-open-${last}`)).toHaveAttribute('aria-label', 'Продолжить')
      await shot(page, '10-drafts-continue')
      await page.getByTestId(`import-open-${last}`).click()
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()

      // прежний адрес мастера — редирект на страницу пакета
      await page.goto(`/#/imports?draft=${last}`)
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${last}$`))
      await expect(page.locator(`[data-testid="import-panel-${last}"]`)).toBeVisible()
      // мир стенда как был: черновик спека удаляется
      expect((await request.delete(`/api/v1/imports/${last}`, { headers: auth })).status()).toBe(200)
    })

  /** гон отступов (ui-rules-guard «Блоки с текстом — с внутренними отступами»): в блоках
   *  мастера с рамкой или подложкой (сообщения, блок фильтров таблиц) и в панелях ступеней
   *  текст отстоит от границ не меньше чем на 12 px */
  async function paddingOffences(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const panel = document.querySelector('[data-testid^="import-panel-"]')
      if (!panel) return ['страница пакета не открыта']
      const out: string[] = []
      // подложку и отступ сообщения несёт .p-message-content (обёртка .p-message без паддинга)
      for (const el of Array.from(panel.querySelectorAll('.p-message-content, .p-steppanel-content, .app-table-filters'))) {
        if (!(el instanceof HTMLElement) || el.offsetParent === null) continue
        const cs = getComputedStyle(el)
        const pad: [string, number][] = [['top', parseFloat(cs.paddingTop)],
          ['right', parseFloat(cs.paddingRight)], ['bottom', parseFloat(cs.paddingBottom)],
          ['left', parseFloat(cs.paddingLeft)]]
        for (const [side, v] of pad) {
          if (v < 12) out.push(`${el.className.split(' ')[0]}: padding-${side}=${v}px`)
        }
      }
      return out
    })
  }

  test('масштаб: книга на 620 сотрудников — крошки страницы пакета, обзор в плитках с числами, таблица постранично 20/50/100, поиск находит одного; отступы блоков — не теснее 12 px',
    async ({ page, request }) => {
      await login(page, USERS.admin)
      const imports = new ImportsPage(page)
      const layout = new LayoutPage(page)
      const auth = await adminAuth(request)
      // черновик из большой книги: загрузка ничего не меняет (в системе ничего не создаётся)
      const id = await createDraft(request, auth, 'staff', 'staff-scale-620.xlsx')
      await imports.openBatch(id)
      // крошки страницы пакета: «Perf Review › Импорт данных › Черновик #N» (Н6: раздел
      // крошки = пункт меню, крошки типа больше нет)
      await expect(layout.crumbs).toBeVisible()
      expect(await layout.crumbCount()).toBe(3)
      await expect(layout.crumb(1)).toHaveText('Импорт данных')
      await expect(layout.crumb(2)).toHaveText(`Черновик #${id}`)
      expect(await layout.crumb(2).getAttribute('href')).toBeNull()
      // ступень «Проверка»: строки без ошибок; блоки с подложкой — с отступом от 12 px
      await expect(imports.verdict).toContainText('Проверка пройдена: распознано строк файла — 620')
      expect(await paddingOffences(page), 'отступы на ступени «Проверка»').toEqual([])
      // настройки пустые — подтверждение открывает обзор последствий
      await page.getByTestId('import-settings-confirm').click()
      await expect(page.getByTestId('import-apply')).toBeVisible()
      expect(await paddingOffences(page), 'отступы на обзоре последствий').toEqual([])
      // плитки-сводки с числами: все 620 — новые сотрудники; новые подразделения — столько,
      // сколько насчитал сервер для этого мира (плитка показывает его же расчёт): в сиде
      // может уже быть подразделение с таким именем (20.12: 31 вместо ожидавшихся 32)
      await expect(imports.chip('create')).toContainText('Создать · 620')
      const newUnits = (await batch(request, auth, id))!.changes?.new_units?.length ?? 0
      expect(newUnits).toBeGreaterThan(0)
      await expect(imports.chip('new_units')).toContainText(`Новые подразделения · ${newUnits}`)
      // пустые типы приглушены: видны, но не нажимаются
      await expect(imports.chip('update')).toBeDisabled()
      // одна таблица типа «Создать», постранично: 20 → 50 → 100 строк на странице
      await expect(imports.changesTable.locator('tbody tr')).toHaveCount(20)
      const pager = imports.changesTable.locator('.p-paginator')
      await pager.locator('.p-select').click()
      await page.getByRole('option', { name: '50', exact: true }).click()
      await expect(imports.changesTable.locator('tbody tr')).toHaveCount(50)
      await expect(imports.changesTable).toContainText('1–50 из 620')
      await pager.locator('.p-select').click()
      await page.getByRole('option', { name: '100', exact: true }).click()
      await expect(imports.changesTable.locator('tbody tr')).toHaveCount(100)
      // поиск по ФИО находит одного из 620
      await page.getByTestId('changes-q').fill('Масштабов Сотрудник 619')
      await expect(imports.changesTable.locator('tbody tr')).toHaveCount(1)
      await expect(imports.changesTable).toContainText('scale-620-619@example.com')
      await shot(page, '11-scale-changes')
      // мир стенда как был: черновик удаляется
      expect((await request.delete(`/api/v1/imports/${id}`, { headers: auth })).status()).toBe(200)
    })
})

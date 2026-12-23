import { mkdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import {
  activeSoftMatrix, adminAuth, employeeId, login, sessions, setSoftRegistry, syncRole,
  userAuth, USERS, type Auth, type Who,
} from './helpers'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { IncomingPage } from './pages/IncomingPage'
import { LayoutPage } from './pages/LayoutPage'
import { ImportsPage } from './pages/ImportsPage'

/**
 * Внешние кадровые события (change external-hr-events) — путь заказчика. Книга без
 * линейного руководителя: предпросмотр называет события и последствия по каждому
 * месту («что будет»), применение исполняет их — страница пакета в разделе «Импорт
 * данных» показывает «что сделано» по каждому месту, журнал переходов и аудит —
 * вкладками. Место в ручном приводе: последствие уходит в очередь «Ждут решения»
 * («Решения по событиям»), администратор применяет его оттуда. «Заменить во всех
 * местах» — процедура по сотруднику с карточки до прихода кадра.
 *
 * Мир спек готовит себе сам: отдельная тестовая ветка (направление → отдел →
 * команда) с тестовыми именами и тремя сессиями под двумя утверждающими. Сцены
 * идут по одному миру подряд: вторая деактивирует сотрудника с сессией, третья
 * заменяет руководителя, ставшего утверждающим в первой.
 */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const SHOT_DIR = 'e2e/screenshots/external-hr-events'
const KOVALEV: Who = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
const LEAD: Who = { email: 'test-hrlead@itgri.ru', role: 'line-manager' }
const BOSS: Who = { email: 'test-hrboss@itgri.ru', role: 'line-manager' }
const EMP1 = 'test-hremp1@itgri.ru'
const EMP2 = 'test-hremp2@itgri.ru'
const EMP3 = 'test-hremp3@itgri.ru'
const BOSS_NAME = 'Хробосс Босс'
const AUTO = { approver: 'auto', subject_sessions: 'auto' }

type Preview = { batch_id: number; hr_events: { events: unknown[]; pending: number } | null }
type Decision = { id: number; status: string; employee_id: number }
type ImportRow = { id: number; events: number; pending: number }
type World = { boss: number; emp1: number; emp2: number; emp3: number; s1: number; s2: number; s3: number }

/** штатный импорт кадровой матрицы через API (деактивация — по флагу); ответ предпросмотра */
async function importStaff(r: APIRequestContext, auth: Auth, file: string,
                           deactivateMissing = false): Promise<Preview> {
  const preview = await r.post('/api/v1/imports/staff/preview', { headers: auth,
    multipart: { file: { name: file, mimeType: XLSX,
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `staff preview: ${await preview.text()}`).toBe(200)
  const body = (await preview.json()) as Preview
  if (deactivateMissing) {  // деактивация — настройка пакета: apply параметров не принимает
    const saved = await r.patch(`/api/v1/imports/${body.batch_id}/settings`, { headers: auth,
      data: { values: { deactivate_missing: true }, confirmed: true } })
    expect(saved.status(), `staff settings: ${await saved.text()}`).toBe(200)
  }
  const applied = await r.post(`/api/v1/imports/${body.batch_id}/apply`, { headers: auth })
  expect(applied.status(), `staff apply: ${await applied.text()}`).toBe(200)
  return body
}

/** учётка сотрудника (dev-вход синхронизирует роль — как syncRole); id — утверждающему сессии */
async function userId(r: APIRequestContext, who: Who): Promise<number> {
  const me = await r.get('/api/v1/auth/me', { headers: await userAuth(r, who) })
  expect(me.status(), `auth/me ${who.email}`).toBe(200)
  return ((await me.json()) as { id: number }).id
}

/** запуск сессии сотруднику с явным утверждающим (id учётки) */
async function launch(r: APIRequestContext, auth: Auth, employee: number, approverUserId: number) {
  const res = await r.post('/api/v1/competencies/assessment-sessions', { headers: auth,
    data: { employee_id: employee, goal: 'regular', approver_user_id: approverUserId } })
  expect(res.status(), `сессия сотрудника ${employee}: ${await res.text()}`).toBe(201)
  return ((await res.json()) as { id: number }).id
}

/** строка пакета из единой таблицы импорта — события пакета и ждущие решения счётчиком */
async function importsRow(r: APIRequestContext, auth: Auth, batchId: number) {
  const res = await r.get('/api/v1/imports', { headers: auth })
  expect(res.status(), 'список пакетов импорта').toBe(200)
  return (((await res.json()) as { items: ImportRow[] }).items).find((b) => b.id === batchId)!
}

/** режимы мест — общая настройка; окно ручного привода держим только на время сцены */
async function setModes(r: APIRequestContext, auth: Auth, modes: Record<string, string>) {
  const res = await r.put('/api/v1/admin/settings',
    { headers: auth, data: { values: { hr_event_modes: modes } } })
  expect(res.status(), `режимы мест: ${await res.text()}`).toBe(200)
}

const shot = (page: Page, name: string) =>
  page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
const toast = (page: Page) => page.locator('.p-toast')

test.describe.serial('Внешние кадровые события (change external-hr-events)', () => {
  let auth: Auth
  let world: World

  test.beforeAll(async ({ request }) => {
    auth = await adminAuth(request)
    mkdirSync(SHOT_DIR, { recursive: true })
  })

  test.afterAll(async ({ request }) => {
    // за собой: тестовая ветка деактивируется книгой сида — соседи по стеку считают
    // деактивируемых только по действующим (zz-спека с книгой «без Ковалёва» ждёт
    // ровно одного); ветка после третьей сцены уже ни в одном месте не стоит — решений нет
    const gone = await importStaff(request, await adminAuth(request), 'staff-org-seed.xlsx', true)
    expect(gone.hr_events?.pending, 'решения по уходящей ветке').toBe(0)
  })

  test('автоматика: смена руководителя и деактивация утверждающего — предпросмотр называет места, применение исполняет', async ({ page, request }) => {
    // мир: тестовая ветка и три сессии — две под линейным руководителем, одна под главой ветки
    await importStaff(request, auth, 'staff-hr-world.xlsx')
    await syncRole(request, KOVALEV)
    await setSoftRegistry(request, auth, await activeSoftMatrix(request, auth),
      [await employeeId(request, KOVALEV.email), await employeeId(request, USERS.lineManager.email)])
    const [leadUser, bossUser] = [await userId(request, LEAD), await userId(request, BOSS)]
    const [e1, e2, e3] = [await employeeId(request, EMP1), await employeeId(request, EMP2),
      await employeeId(request, EMP3)]
    world = { boss: await employeeId(request, BOSS.email), emp1: e1, emp2: e2, emp3: e3,
      s1: await launch(request, auth, e1, leadUser), s2: await launch(request, auth, e2, leadUser),
      s3: await launch(request, auth, e3, bossUser) }

    await login(page, USERS.admin)
    const imports = new ImportsPage(page)
    await imports.open()
    await imports.previewStaff('staff-hr-no-lead.xlsx')
    // обзор последствий — вкладками: кадровые события — своей вкладкой
    await imports.openEvents()
    // без флага деактивации — только смена руководителя: сессию сотрудника утверждает новый руководитель
    await expect(imports.hrPreview).toContainText('Кадровые события: 1')
    const moved = imports.eventRow('Хрванов Иван')
    await expect(moved).toContainText('Смена руководителя')
    await expect(moved.getByTestId('hr-event-managers')).toHaveText(': Хрлид Лид → Хробосс Босс')
    await expect(moved.getByTestId('hr-effect-approver'))
      .toContainText('Новый руководитель сотрудника: 1 сессия → Хробосс Босс')
    await expect(moved.getByTestId('hr-effect-approver-status')).toHaveText('автоматически')
    await expect(imports.hrPreview.getByTestId('hr-event-deactivated')).toHaveCount(0)
    await shot(page, '01-preview-manager-changed')

    // с флагом — второе событие: деактивация руководителя, его сессии-утверждения уходят вышестоящему;
    // места, где менять нечего, названы тоже
    await imports.enableDeactivation()
    await expect(imports.hrPreview).toContainText('Кадровые события: 2')
    const gone = imports.hrEventsTable.locator('tbody tr')
      .filter({ has: page.getByTestId('hr-event-deactivated') })
    await expect(gone).toContainText('Хрлид Лид')
    await expect(gone.getByTestId('hr-effect-approver'))
      .toContainText('Утверждающий переназначен: 2 сессии → Хробосс Босс')
    await expect(gone.getByTestId('hr-effect-subject_sessions')).toContainText('Открытых сессий у сотрудника нет')
    await expect(gone.getByTestId('hr-effect-subject_sessions-status')).toHaveText('без изменений')
    await expect(gone.getByTestId('hr-effect-registry')).toContainText('В реестре ответственных не стоит')
    await expect(imports.hrPreview.getByTestId('hr-events-pending')).toHaveCount(0)
    await shot(page, '02-preview-with-deactivation')

    const batch = await imports.applyDeactivation()
    await expect(toast(page)).toContainText('Пакет применён')
    // утверждающий обеих сессий — вышестоящий (участник сессии видит то же самое)
    for (const [emp, sid] of [[world.emp1, world.s1], [world.emp2, world.s2]]) {
      expect((await sessions(request, auth, emp)).find((s) => s.id === sid)?.approver?.full_name,
        `утверждающий сессии ${sid}`).toBe(BOSS_NAME)
    }

    // единый раздел «Импорт данных»: строка пакета — файл и автор; события пакета —
    // счётчиком по API; счётчики журналов видит карточка, таблица их не дублирует
    const row = await importsRow(request, auth, batch)
    expect(row.events, 'кадровые события пакета').toBe(2)
    expect(row.pending).toBe(0)
    const incoming = new IncomingPage(page)
    await incoming.open()
    // применённый пакет закрыт — по умолчанию спрятан (Т12): строка — в «Все»
    await page.getByTestId('imports-table-all').click()
    const line = incoming.batchRow(batch)
    await expect(line).toContainText('staff-hr-no-lead.xlsx')
    await expect(line).toContainText(USERS.admin.email)
    await shot(page, '03-imports-list')

    // страница пакета: «что сделано» по каждому месту (ступень «Результат») + аудит
    // переименования утверждающего (вкладка «Аудит» — грузится при открытии)
    await incoming.openCard(batch)
    await expect(incoming.cardTitle).toHaveText(`Пакет #${batch}`)
    await expect(incoming.cardMeta).toContainText('staff-hr-no-lead.xlsx')
    await expect(incoming.cardMeta).toContainText('Кадровая матрица')
    await expect(incoming.cardEvents.getByTestId('hr-event-deactivated')).toContainText('Хрлид Лид')
    await expect(incoming.cardEvents.getByTestId('hr-effect-approver-status').first()).toHaveText('выполнено')
    await expect(incoming.cardEvents.getByTestId('hr-events-pending')).toHaveCount(0)
    await expect(page.getByTestId('batch-audit')).toHaveCount(0)
    await shot(page, '04-batch-card')
    await incoming.tab('Аудит').click()
    await expect(page).toHaveURL(new RegExp(`/imports/staff/${batch}$`))
    await expect(page.getByTestId('batch-audit').locator('tbody tr').filter({ hasText: 'reassign-approver' }))
      .toHaveCount(2)
    // вкладки ленивые: у активной «Аудит» журнала переходов в DOM нет
    await expect(page.getByTestId('import-tracking-journal')).toHaveCount(0)
    await shot(page, '04b-batch-card-audit')
    // страница пакета не грузит чужое: панели разделов живут в DOM одновременно, и id
    // из адреса когда-то заводил скрытой панели «Запуски» запрос чужого запуска (live 19.12)
    await expect(incoming.cardTitle).toHaveText(`Пакет #${batch}`)
    await page.waitForLoadState('networkidle')
    await expect(toast(page).locator('.p-toast-message-error')).toHaveCount(0)
  })

  test('ручной привод: последствие уходит в «Решения по событиям», применяется из очереди; страница пакета называет сделанное', async ({ page, request }) => {
    // деактивация сотрудника с открытой сессией: место «Сессии деактивированного» — ручной привод
    await setModes(request, auth, { approver: 'auto', subject_sessions: 'manual' })
    let batch: number
    let decision: Decision
    try {
      const preview = await importStaff(request, auth, 'staff-hr-no-lead-no-emp2.xlsx', true)
      expect(preview.hr_events?.pending, 'ждущих решений по пакету').toBe(1)
      batch = preview.batch_id
      const queue = await (await request.get('/api/v1/admin/hr-events/decisions', { headers: auth })).json() as Decision[]
      decision = queue.find((d) => d.status === 'pending' && d.employee_id === world.emp2)!

      await login(page, USERS.admin)
      const incoming = new IncomingPage(page)
      // очередь — свой раздел, одна таблица; действия строки — значки
      await incoming.openDecisions()
      await incoming.expectPending(1)
      const pending = incoming.pendingDecisions.locator('tbody tr').filter({ hasText: 'Хрпетров Пётр' })
      await expect(pending).toContainText('Сессии деактивированного')
      await expect(pending).toContainText('Аннулированы причиной «Сотрудник деактивирован»: 1 сессия')
      await expect(incoming.pendingDecisions.locator('thead th').last()).toHaveText('Действия')
      await expect(incoming.pendingDecisions.locator(`[data-testid="hr-decision-apply-${decision.id}"]`)).toHaveText('')
      await shot(page, '05-pending-decision')

      // из очереди — на страницу пакета (ссылка на пакет единого раздела импорта):
      // снимок «что сделано» — на момент применения, ждущее последствие названо так,
      // как было при применении; текущее состояние решения — в очереди
      await incoming.pendingDecisions.getByTestId('hr-decision-batch').click()
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${batch}$`))
      await expect(incoming.cardTitle).toHaveText(`Пакет #${batch}`)
      await expect(incoming.cardEvents.getByTestId('hr-event-deactivated')).toContainText('Хрпетров Пётр')
      await expect(incoming.cardEvents.getByTestId('hr-effect-subject_sessions-status')).toHaveText('ждёт решения')
      // у пакета с кадровыми событиями «Где посмотреть» ведёт в решения и объясняет,
      // что там делать (заказчик 21.12: «что за решение по событиям? что нужно там сделать?»)
      await expect(page.getByTestId('import-result-where')).toBeVisible()
      // имя ссылки = имя раздела меню (синонимы недопустимы)
      await expect(page.getByTestId('import-result-decisions')).toHaveText('Решения по событиям')
      await expect(page.getByTestId('import-result-where')).toContainText('подтвердить, заменить или пропустить')
      await shot(page, '06-batch-card-pending')
      // назад — крошка-родитель «Импорт данных» (пришли из очереди — переход к списку)
      await new LayoutPage(page).goBackToParent()
      await expect(page).toHaveURL(/\/imports\/?$/)
      await expect(incoming.batches).toBeVisible()

      // решение — из очереди: подтверждение модалкой → запрос с id решения; очередь
      // перечитана — закрытых решений в ней нет (только ждущие)
      await incoming.openDecisions()
      await incoming.applyDecision(decision.id)
      await expect(toast(page)).toContainText('Решение применено')
      await incoming.expectPending(0)
      expect((await sessions(request, auth, world.emp2)).find((s) => s.id === world.s2)?.status,
        'сессия деактивированного').toBe('annulled')
    } finally {
      await setModes(request, auth, AUTO)
    }
  })

  test('режимы мест — в настройках, выбор из названных вариантов: «Автоматика» / «На утверждении»', async ({ page, request }) => {
    // заказчик 20.12: тумблер читался как «выключено — можно включить»; теперь — два
    // названных варианта, выбранный виден сразу
    await login(page, USERS.admin)
    let saves = 0
    page.on('request', (r) => {
      if (r.method() === 'PUT' && r.url().includes('/admin/settings')) saves++
    })
    await page.goto('/#/admin/settings')
    const modes = page.getByTestId('hr-modes-table')
    const approver = modes.getByTestId('hr-mode-approver')
    /** выбранный вариант — нажатая кнопка группы */
    const chosen = () => approver.locator('[aria-pressed="true"]')
    try {
      await expect(approver).toHaveText(/Автоматика/)
      await expect(approver).toHaveText(/На утверждении/)
      await expect(chosen()).toHaveText('Автоматика')

      await approver.getByText('На утверждении', { exact: true }).click()
      const confirm = page.getByRole('dialog').filter({ hasText: '«На утверждении»?' })
      await expect(confirm).toContainText('Решения по событиям')
      await confirm.getByRole('button', { name: 'Оставить на утверждении' }).click()
      await expect(chosen()).toHaveText('На утверждении')
      expect(saves, 'запрос настройки').toBe(1)
      // непереключаемое место — подписью, без выбора
      await expect(modes.getByTestId('hr-mode-registry')).toHaveText('Автоматика')
      await shot(page, '07-hr-modes')

      // отмена — настройка не тронута, выбранный вариант на месте
      await approver.getByText('Автоматика', { exact: true }).click()
      const cancel = page.getByRole('dialog').filter({ hasText: '«Автоматика»?' })
      await cancel.getByRole('button', { name: 'Отмена' }).click()
      await expect(cancel).toHaveCount(0)
      await expect(chosen()).toHaveText('На утверждении')
      expect(saves, 'после отмены новых запросов нет').toBe(1)
    } finally {
      await setModes(request, auth, AUTO)
    }
  })

  test('«Заменить во всех местах»: превью мест с карточки, применение уводит сессии-утверждения администратору', async ({ page, request }) => {
    await login(page, USERS.admin)
    const card = new EmployeeCardPage(page)
    await card.openReplace(world.boss)
    const dialog = page.getByTestId('replace-dialog')
    const events = dialog.getByTestId('replace-hr-events')
    await expect(events).toContainText('Кадровые события: 1')
    // у главы ветки нет вышестоящего — обе сессии под его утверждением уходят администратору
    await expect(events.getByTestId('hr-effect-approver'))
      .toContainText('Утверждающий переназначен: 2 сессии → администратор')
    await expect(events.getByTestId('hr-effect-approver-status')).toHaveText('автоматически')
    await expect(events.getByTestId('hr-effect-subject_sessions')).toHaveCount(0)
    await shot(page, '07-replace-preview')

    const sending = page.waitForRequest((r) => r.method() === 'POST'
      && r.url().includes(`/hr-events/employees/${world.boss}/replace`))
    await dialog.getByTestId('replace-confirm').click()
    await page.getByRole('dialog').filter({ hasText: 'Заменить во всех местах?' })
      .getByRole('button', { name: 'Заменить' }).click()
    await sending
    await expect(toast(page)).toContainText('Заменён во всех местах')
    for (const [emp, sid] of [[world.emp1, world.s1], [world.emp3, world.s3]]) {
      expect((await sessions(request, auth, emp)).find((s) => s.id === sid)?.approver,
        `утверждающий сессии ${sid}`).toBeNull()
    }
    // кадры не меняются: сотрудник остаётся действующим (его и находит список действующих)
    expect(await employeeId(request, BOSS.email)).toBe(world.boss)

    // повторное открытие — с чистого состояния: сотрудник больше нигде не стоит
    await card.openReplace(world.boss)
    await expect(dialog.getByTestId('replace-empty')).toBeVisible()
    await shot(page, '08-replace-empty-after')
  })
})

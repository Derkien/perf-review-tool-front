import { test, expect, APIRequestContext } from '@playwright/test'
import { adminAuth, allAssignments, cancelAssignments, confirmSide as confirmSideWithComments, employeeId,
         hardDeleteSession, login, REASON, USERS, userAuth } from './helpers'

// change assessment-session-responsibles: задание оценки — только действующему;
// по сид-реестру soft это Ковалёв, Логинов — запасный
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { MyReviewPage } from './pages/MyReviewPage'
import { ReassessmentPage } from './pages/ReassessmentPage'
import { LayoutPage } from './pages/LayoutPage'
import { AssignmentsPage } from './pages/AssignmentsPage'
import { OutboxPage } from './pages/OutboxPage'
import { CycleSettingsPage } from './pages/CycleSettingsPage'
import { StateMachinesPage } from './pages/StateMachinesPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Группа 10 change competency-reassessment-notifications, сквозной через nginx стенда.
 * Команда: Дзюба (android, employee; лин — Ковалёв), Бэкендов (backend, employee; лин — Логинов),
 * функц — Гриценко; admin. Мир создаёт scripts/seed_demo.py (staff-seed + схемы + история v1):
 * тесты самодостаточны, id сотрудников вычисляются, живая база не используется.
 * Попутно снимаем сценарий заказчика в e2e/screenshots/reassessment/ (tasks.md 15.2).
 */

let DZIUBA = 0
let DZUBA = 0
const today = () => new Date().toISOString().slice(0, 10)

test.beforeAll(async ({ request }) => {
  // e2e-мир создан сидом (scripts/seed_demo.py); id вычисляем, не хардкодим
  DZIUBA = await employeeId(request, USERS.employee.email)
  DZUBA = await employeeId(request, 'dziuba_v_s@itgri.ru')
})

async function adminLogin(r: APIRequestContext) {
  const resp = await r.post('/api/v1/auth/dev-token', {
    data: { email: USERS.admin.email, role: USERS.admin.role },
  })
  const { access_token } = await resp.json()
  return { Authorization: `Bearer ${access_token}` }
}

/** запуск переоценки напрямую API (UI-конвейер — отдельный сценарий) */
async function launchReassessment(r: APIRequestContext, employeeIds: number[]) {
  const auth = await adminLogin(r)
  const resp = await r.post('/api/v1/admin/competency-reassessment/launch', {
    headers: auth,
    data: { employee_ids: employeeIds },
  })
  expect(resp.status(), 'запуск переоценки').toBe(200)
  return (await resp.json()) as { launch_id: number }
}

/** перезапускаемость сюита: hard-delete сессий сотрудника за окно свежести (30 дн + запас),
 * чтобы прогон любого дня начинался с несвежей разметки — вчерашние отметки прошлого
 * прогона иначе держат launch-скип «свежая оценка» (грабля 11.11: reset только сегодня).
 * Soft-delete не годится — оживил бы старые created_at, а правило «задним числом
 * не закрывается» оставило бы задания открытыми. */
/** Одиночный запуск сессии от админа (v2: задания исполнителям парой всегда;
 *  reason обходит мин-период после недавней закрытой сессии). */
async function createSession(r: APIRequestContext, employeeId: number): Promise<number> {
  const auth = await adminLogin(r)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth,
    data: { employee_id: employeeId, goal: 'regular', reason: 'e2e: повторный запуск' },
  })
  expect(resp.status(), `create session ${employeeId}: ${await resp.text()}`).toBe(201)
  return (await resp.json()).id as number
}

/** Подтвердить сторону-анкету исполнителем (v2: подтверждение закрывает задание;
 *  комментарий к каждому этапу стороны обязателен — change 3 v5). */
async function confirmSide(r: APIRequestContext, user: { email: string; role: string },
                           employeeId: number, role: 'self' | 'manager',
                           typeCode: string | null = null): Promise<boolean> {
  const auth = await adminLogin(r)
  const sessions = await (await r.get(
    `/api/v1/competencies/employees/${employeeId}/assessment-sessions`, { headers: auth })).json()
  const open = (sessions as { id: number; status: string }[]).find((s) => s.status === 'open')
  if (!open) return false
  return (await confirmSideWithComments(r, user, employeeId, open.id, role, typeCode)) === 200
}

async function resetTodaySessions(r: APIRequestContext, employeeId: number) {
  const auth = await adminLogin(r)
  // v2: сессии-пары по id. Свежие (открытые или закрытые в окне 35д) hard-delete:
  // их системные отметки держали бы launch-скип «свежая оценка» и мин-период
  const windowStart = Date.now() - 35 * 86_400_000
  const list = await (await r.get(
    `/api/v1/competencies/employees/${employeeId}/assessment-sessions`, { headers: auth })).json()
  for (const s of (list as { id: number; status: string; closed_at: string | null }[])) {
    // свежая = любая, кроме явно старых (closed_at раньше окна): open и pending/
    // approved без старого closed_at тоже держали бы мин-период/гейты запуска
    const old = s.closed_at && new Date(s.closed_at).getTime() < windowStart
    if (old) continue
    await hardDeleteSession(r, auth, s.id)
  }
  // и отменить его открытые задания прошлых прогонов (upsert не двигает created_at —
  // «задним числом не закрывается» оставил бы их открытыми навсегда); manager-задания
  // висят на руководителе — берём и как исполнителя, и как объект
  const ids = [
    ...(await allAssignments(r, auth, { assignee_id: employeeId })),
    ...(await allAssignments(r, auth, { subject_id: employeeId })),
  ].filter((a) => ['pending', 'notified'].includes(a.status)
    && (a.assignee?.id === employeeId || a.subject?.id === employeeId))
    .map((a) => a.id)
  await cancelAssignments(r, auth, [...new Set(ids)])
}

/** разметка сотрудника по всем пунктам схем скоупа (кроме skipCount последних) */
async function fillMarks(r: APIRequestContext, who: typeof USERS.employee,
                         employeeId: number, assessorKind: 'self' | 'manager',
                         skipCount = 0) {
  // орг-семантика API: line-manager метит только soft, functional-manager — только hard
  const kinds = (assessorKind === 'manager' && who.role === 'line-manager')
    ? (['soft'] as const) : (['soft', 'hard'] as const)
  const resp = await r.post('/api/v1/auth/dev-token', {
    data: { email: who.email, role: who.role },
  })
  const { access_token } = await resp.json()
  const headers = { Authorization: `Bearer ${access_token}` }
  const card = await (await r.get(`/api/v1/staff/employees/${employeeId}`, { headers })).json()
  const grade = card.grade
  // change 3: разметка только внутри сессии — найти открытую (создаётся launch'ем)
  const sessResp = await r.get(`/api/v1/competencies/employees/${employeeId}/assessment-sessions`, { headers })
  const sessions = await sessResp.json()
  let openSession = (sessions as { id: number; status: string }[]).find((s) => s.status === 'open')
  if (!openSession) {
    // change 3: создать сессию (launch мог не создать — напр., задание уже было открыто)
    const admResp = await r.post('/api/v1/auth/dev-token', {
      data: { email: 'admin@itgri.ru', role: 'admin' } })
    const admTok = (await admResp.json()).access_token
    const createResp = await r.post('/api/v1/competencies/assessment-sessions', {
      headers: { Authorization: `Bearer ${admTok}` },
      data: { employee_id: employeeId, goal: 'baseline', reason: 'e2e: fillMarks' },
    })
    if (createResp.status() === 201) openSession = await createResp.json()
  }
  const sessionId = openSession?.id
  for (const kind of kinds) {
    const rows = await (await r.get(`/api/v1/competencies/employees/${employeeId}/matrix`, {
      headers, params: { type_code: kind },
    })).json()
    const items = rows.slice(0, Math.max(rows.length - skipCount, 0))
    for (const row of items) {
      const mark = await r.post('/api/v1/competencies/marks', {
        headers,
        data: { employee_id: employeeId, item_id: row.item_id, level: grade,
                session_id: sessionId, assessed_on: today(), assessor_kind: assessorKind },
      })
      expect(mark.status(), `createMark ${row.item}`).toBeLessThan(300)
    }
  }
}

async function myAssignments(r: APIRequestContext, who: typeof USERS.employee) {
  const resp = await r.post('/api/v1/auth/dev-token', {
    data: { email: who.email, role: who.role },
  })
  const { access_token } = await resp.json()
  const list = await (await r.get('/api/v1/assignments/mine', {
    headers: { Authorization: `Bearer ${access_token}` },
  })).json()
  return list as { id: number; kind: string; status: string }[]
}

test.describe.serial('Задания: хаб «Оценки» и жизненный цикл', () => {

  test('10.1: хаб — «Требует действия» отдельно от «Ожидают»; ждущее условия задание неактивно, с причиной; тимлид — не пир', async ({ page, request }) => {
    // Мир сида (22.12): у Логинова в «Требует действия» — анкета подчинённого (цикл сбора
    // ачивок) и задание «Оценить коллегу» цикла оценок пиров: Бэкендова он оценивает как
    // линейный рукль; Дзюбу — как пир (тимлид — не пир своему подчинённому, ТЗ 23.11).
    // «Ожидают» — мир спеки: Дзюба в цикле оценок пиров запросил правку анкеты — его
    // задание «как пир» ждёт, пока анкета снова отправлена; за собой запрос отклоняется
    // с причиной, анкета принимается заново — как в сиде
    const auth = await adminAuth(request)
    const dzubaAuth = await userAuth(request, { email: 'dziuba_v_s@itgri.ru', role: 'employee' })
    const peerCycle = ((await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json()) as
      { id: number; name: string }[]).find((c) => c.name === 'Тестовый цикл · peer-review')!
    const questionnaire = ((await (await request.get('/api/v1/reviews/self-reviews', { headers: auth,
      params: { cycle_id: peerCycle.id, page_size: 200 } })).json()) as
      { items: { id: number; status: string; employee_id: number }[] }).items
      .find((i) => i.employee_id === DZUBA)!
    expect(questionnaire, 'анкета Дзюбы в цикле оценок пиров').toBeTruthy()
    // запрос правки — с «отправлено»: принятую анкету админ возвращает в «отправлено»
    if (questionnaire.status === 'edit-requested') {
      // прошлый прогон упал до уборки: запрос уже висит — сначала решение по нему
      const declined = await request.post(`/api/v1/reviews/self/${questionnaire.id}/approve-edit`,
        { headers: auth, data: { approve: false, reason: 'Основания для правки не подтверждены' } })
      expect(declined.status(), `отклонение висячего запроса: ${await declined.text()}`).toBeLessThan(300)
      questionnaire.status = 'submitted'
    }
    if (questionnaire.status === 'accepted') {
      const reopened = await request.post(`/api/v1/reviews/self-reviews/${questionnaire.id}/reopen`,
        { headers: auth, data: { reason: 'Принято по ошибке' } })
      expect(reopened.status(), `отмена принятия: ${await reopened.text()}`).toBeLessThan(300)
    }
    const editRequested = await request.post(`/api/v1/reviews/self/${questionnaire.id}/edit-request`,
      { headers: dzubaAuth, params: { comment: 'E2E: дополнить достижения' } })
    expect(editRequested.status(), `запрос правки: ${await editRequested.text()}`).toBeLessThan(300)

    try {
      await login(page, USERS.lineManager)
      const hub = new AssessmentsHubPage(page)
      await hub.open()
      await expect(hub.table.getByText('Тип задания')).toBeVisible()
      await expect(hub.table.getByText('Состояние', { exact: true })).toBeVisible()
      // по умолчанию — «Требует действия»: анкета подчинённого (change
      // self-review-acceptance: очередь хаба — по всем живым циклам, строка называет цикл)
      // и активные задания оценки коллеги цикла оценок пиров (сид, order:91)
      const questionnaireRow = hub.selfRow('Бэкендов', 'Тестовый цикл · self-review')
      await expect(questionnaireRow).toBeVisible()
      await expect(questionnaireRow.getByTestId('hub-act-self-accept')).toBeVisible()
      await expect(questionnaireRow.getByTestId('hub-act-self-return')).toBeVisible()
      const asManager = hub.table.getByRole('row').filter({ hasText: 'Бэкендов' })
        .filter({ hasText: 'Оценка коллеги · как лин. рукль' })
      await expect(asManager).toHaveCount(1)
      // задание Дзюбы «как пир» — ждёт (см. «Ожидают»); тимлид — не пир своему
      // подчинённому: строки Бэкендова «как пир» нет
      await expect(hub.table.getByRole('row').filter({ hasText: 'Дзюба' })).toHaveCount(0)
      await expect(hub.table.getByRole('row').filter({ hasText: 'Бэкендов' })
        .filter({ hasText: 'как пир' })).toHaveCount(0)
      // число плашки = строкам раздела
      const actionRows = await hub.table.locator('tbody tr').count()
      expect(actionRows, 'анкета + задание оценки коллеги').toBeGreaterThanOrEqual(2)
      await expect(hub.chip('Требует действия')).toContainText(`· ${actionRows}`)
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/01-states-spare.png', fullPage: true })

      // «Ожидают» — ждущее условия задание: неактивно, причина называет состояние
      // селф-ревью коллеги (запрошена правка): что случилось и когда задание появится;
      // действий нет; слова «заблокировано» нет
      await hub.selectState('Ожидают')
      const waiting = hub.table.getByRole('row').filter({ hasText: 'Дзюба' }).first()
      await expect(waiting).toBeVisible()
      await expect(waiting).toContainText('Оценка коллеги · как пир')
      await expect(waiting.getByTestId('state-waiting')).toBeVisible()
      await expect(waiting.getByTestId('waiting-reason')).toHaveText(
        'коллега попросил правку селф-ревью — появится здесь, когда селф-ревью снова будет отправлено')
      await expect(waiting.locator('button')).toHaveCount(0)
      await expect(page.getByText('заблокировано', { exact: false })).toHaveCount(0)
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/01b-waiting-spare.png', fullPage: true })

    // счётчики отражают состояние списков — под действующим стороны soft (Ковалёв,
    // действующий сессии Дзюбы): число в кнопке состояния = строкам раздела,
    // бейдж меню = числу «Требует действия»; «Ожидают» в бейдж меню не входит
    await page.goto('about:blank')
    await login(page, KOVALEV)
    await hub.open()
    // строки рендерятся по ответу mine(): число плашки = строкам раздела по подписи
    // таблицы («строк: N») — у Ковалёва раздел длиннее страницы (20 строк в DOM),
    // каунт «tbody tr» числа плашки не повторяет; бейдж меню = числу «Требует действия»
    await expect(hub.table.getByTestId('state-active').first()).toBeVisible()
    const activeN = await hub.rowsTotal()
    await expect(hub.chip('Требует действия')).toContainText(`· ${activeN}`)
    await expect(hub.menuBadge.first()).toHaveText(String(activeN))
    // «Все оценки» — сумма состояний; фильтр состояния снимается: ожидающие строки
    // ищутся и фильтруются вместе с остальными (заказчик 16.12)
    await hub.selectState('Все оценки')
    const allRows = await hub.rowsTotal()
    expect(await hub.countOf('Все оценки'), 'число «Все оценки» = строкам раздела').toBe(allRows)
    expect(allRows, 'все строки — не меньше активных').toBeGreaterThanOrEqual(activeN)
    expect(await hub.table.locator('tbody tr').count(), 'строки раздела отрендерены').toBeGreaterThan(0)
    await expect(hub.chip('Все оценки')).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/01a-all-states.png', fullPage: true })
    // число в плашке «Ожидают» = строкам раздела (у Ковалёва ждущих нет — ждущее
    // «оценка коллеги» висит у Логинова, раздел показывает пустое состояние)
    await hub.selectState('Ожидают')
    const waitingRows = await hub.table.getByTestId('state-waiting').count()
    expect(await hub.countOf('Ожидают'), 'число состояния = строкам раздела').toBe(waitingRows)
    if (!waitingRows) await expect(hub.emptyFilter).toBeVisible()
    // анкеты подчинённых — не в хабе
    await expect(page.getByRole('tab', { name: 'Анкеты подчинённых' })).toHaveCount(0)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/01-states.png', fullPage: true })
    } finally {
      // за собой: запрос правки отклонён (причина — пресет, Ф6), анкета снова принята —
      // решает админ: линейный руководитель Дзюбы — Ковалёв, не Логинов (403 «не подчиняется»)
      const declined = await request.post(`/api/v1/reviews/self/${questionnaire.id}/approve-edit`,
        { headers: auth, data: { approve: false, reason: 'Основания для правки не подтверждены' } })
      expect(declined.status(), `отклонение правки: ${await declined.text()}`).toBeLessThan(300)
      const accepted = await request.post(`/api/v1/reviews/self-reviews/${questionnaire.id}/accept`,
        { headers: auth, data: {} })
      expect(accepted.status(), `приём анкеты: ${await accepted.text()}`).toBeLessThan(300)
    }
  })

  test('10.2: /peer-review редиректит в /assessments; очередь рендерится, значок в меню', async ({ page, request }) => {
    await resetTodaySessions(request, DZIUBA)
    await launchReassessment(request, [DZIUBA])
    await login(page, USERS.employee)
    const hub = new AssessmentsHubPage(page)
    await hub.openFromLegacyPeerReview()
    await expect(page).toHaveURL(/#\/assessments/)
    // карточка самооценки с типом и адресатом из API
    await expect(page.getByText('Самооценка компетенций', { exact: false })).toBeVisible()
    // счётчик ожидающих в меню
    await expect(hub.menuBadge.first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/01-hub-queue.png' })
    // гайд «Как это работает» сворачивается (14.1 e2e-часть 10.10)
    await hub.guideHead.click()
    await expect(page.getByText('Типы заданий:')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/02-hub-guide.png', fullPage: true })
  })

  test('10.3: клик по уведомлению ведёт в хаб; разметка закрывает задание, счётчик падает', async ({ page, request }) => {
    // уведомление о запуске со ссылкой
    await login(page, USERS.employee)
    const notifications = new NotificationsPage(page)
    const hub = new AssessmentsHubPage(page)
    await notifications.open()
    // журнал длиннее страницы (сид волны + ранние тесты): уведомление ищем поиском
    await notifications.filterQ.fill('переоценк')
    await expect(page.getByText('переоценк', { exact: false }).first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/03-notification.png' })
    // строка не кнопка (notifications-journal-table): переход — действием «Открыть»
    await notifications.openItem('переоценк')
    await expect(page).toHaveURL(/#\/assessments/)

    // частичное заполнение: прогресс покрытия в формате «X/Y»
    const before = await myAssignments(request, USERS.employee)
    const self = before.find((a) => a.kind === 'competency-self')
    expect(self, 'задание самооценки открыто').toBeTruthy()
    await fillMarks(request, USERS.employee, DZIUBA, 'self', 2) // все, кроме двух пунктов
    await page.reload()
    await expect(page.getByText(/\d+ из \d+/).first()).toBeVisible()

    // v2: полнота не закрывает задание — закрывает ПОДТВЕРЖДЕНИЕ стороны
    // исполнителем; после него очередь пустеет, счётчик уходит
    await fillMarks(request, USERS.employee, DZIUBA, 'self', 0)
    expect(await confirmSide(request, USERS.employee, DZIUBA, 'self')).toBe(true)
    await page.reload()
    await expect(hub.emptyQueue).toBeVisible()
    await expect(hub.menuBadge).toHaveCount(0)
  })

  test('10.4: руководитель — таблица заданий и анкеты подчинённых; подтверждение закрывает', async ({ page, request }) => {
    await resetTodaySessions(request, DZUBA)
    // одиночный запуск: bulk-launch скипает «свежего» после reset сотрудника,
    // а одиночный создаёт задания парой всегда (v2)
    await createSession(request, DZUBA)
    const manager = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
    await login(page, manager)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    // одна таблица: колонки и строка Дзюбы с типом задания
    // (Дзюбу ищем внутри таблицы: в скрытых опциях фильтра-Select имя встречается раньше)
    await expect(hub.table.getByText('Тип задания')).toBeVisible()
    const row = hub.taskRow('Дзюба', 'Оценка · soft')
    await expect(row).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/04-manager-table.png' })
    // состояние — отдельная колонка: задание Дзюбы требует действия
    await expect(row.getByTestId('state-active')).toBeVisible()
    // анкеты ассесментов — отдельный раздел (приёмка 23.12), пункт меню у «Оценок»
    await expect(page.getByRole('tab', { name: 'Анкеты подчинённых' })).toHaveCount(0)
    await page.goto('/#/questionnaires')
    const anketas = page.getByTestId('questionnaires')
    await expect(anketas.getByText('Дзюба', { exact: false }).first()).toBeVisible()
    await expect(anketas.getByText('Оценка · soft', { exact: false }).first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/05-subordinates-queue.png' })
    await hub.open()
    await expect(hub.row('Дзюба')).toBeVisible()

    // полная manager-разметка soft + ПОДТВЕРЖДЕНИЕ стороны (v2) — задание
    // закрывается, счётчик уходит
    await fillMarks(request, manager, DZUBA, 'manager', 0)
    expect(await confirmSide(request, manager, DZUBA, 'manager', 'soft')).toBe(true)
    await page.reload()
    // моя часть готова, сессия в работе: задание Дзюбы уходит в «Ожидают» —
    // неактивной строкой с тем, чего ждём, — без действий
    await hub.selectState('Ожидают')
    const done = hub.row('Дзюба').first()
    await expect(done.getByTestId('state-waiting')).toBeVisible()
    const reason = done.getByTestId('waiting-reason')
    await expect(reason).toContainText('моя часть готова · ждём')
    await expect(reason).toContainText('самооценку')
    await expect(reason).toContainText('оценку hard')
    await expect(reason).toContainText('затем сессия уйдёт на утверждение')
    await expect(done.locator('button')).toHaveCount(0)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/01b-waiting.png', fullPage: true })
    // в «Требует действия» задание оценки сессии Дзюбы больше нет; «Завершено» —
    // только полностью завершённые: сессия ещё в работе, её строки там нет (готовые
    // «оценки коллеги» сидовых циклов у Ковалёва — другие задания, им там место)
    await hub.selectState('Требует действия')
    await expect(hub.taskRow('Дзюба', 'Оценка · soft')).toHaveCount(0)
    await hub.selectState('Завершено')
    await expect(hub.taskRow('Дзюба', 'Оценка · soft')).toHaveCount(0)
  })

  test('10.7: принудительное закрытие из реестра заданий — отметки «по норме грейда» и счётчики полноты в сессии', async ({ page, request }) => {
    // самооценка Дзюбы не свежая → запуск создаёт self-задание; заполняем 15/20-стиль (без 2 пунктов)
    await resetTodaySessions(request, DZUBA)
    await launchReassessment(request, [DZUBA])
    const manager = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
    // manager-разметка полная — единственное незаполненное в запуске: self с 2 пробелами
    await fillMarks(request, manager, DZUBA, 'manager', 0)
    await fillMarks(request, { email: 'dziuba_v_s@itgri.ru', role: 'employee' }, DZUBA, 'self', 2)

    await login(page, USERS.admin)
    const assignments = new AssignmentsPage(page)
    await assignments.open()
    // принудительное закрытие — действие строки задания: кнопка на каждую
    // незакрытую схему (пробелы в self soft/hard и пустой manager hard — закрываем все)
    const forceCloseBtns = () => assignments.forceCloseBtns('Дзюба')
    // реестр грузится, а count() элемента не ждёт — под нагрузкой полного прогона получал 0
    await expect(forceCloseBtns().first()).toBeVisible()
    let remaining = await forceCloseBtns().count()
    expect(remaining).toBeGreaterThan(0)
    while (remaining > 0) {
      await forceCloseBtns().first().click()
      // число непокрытых зависит от мира (e2e-сид: 3 из 3) — проверяем форму текста
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText(/Непокрыто: \d+ из \d+/)
      await expect(dialog).toContainText('По ним будут проставлены нормы грейда')
      await expect(dialog).toContainText('пункту без нормы — уровень грейда')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/06-force-close-modal.png' })
      // окно причины (Ф6): пресет markup-force-close-reason обязателен
      await assignments.pickReason(REASON.forceClose)
      await dialog.getByRole('button', { name: 'Закрыть принудительно' }).click()
      await expect(page.getByText('Проставлено системных отметок').first()).toBeVisible()
      remaining -= 1
      await expect(forceCloseBtns()).toHaveCount(remaining)
    }

    // сессия сотрудника: признак системных значений у статуса; в матрице
    // соответствий — единая подпись «по норме грейда» и счётчики полноты сторон
    const card = new EmployeeCardPage(page)
    await card.open(DZUBA)
    await expect(page.getByText('по норме грейда', { exact: false }).first()).toBeVisible()
    await card.openSessionView()
    // системные значения — единая подпись «по норме грейда» (второй строкой под уровнем)
    await expect(page.getByTestId('sys-mark').first()).toHaveText('по норме грейда')
    // «N/M пользователем, K/M по норме»: самооценку закрыли принудительно — есть системная часть
    await expect(page.getByTestId('session-counts'))
      .toContainText(/Самооценка: \d+\/\d+ пользователем, [1-9]\d*\/\d+ по норме/)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/07-default-marks.png', fullPage: true })
  })

  test('10.5: мастер запуска — фильтры → проверка списка → модалка → карточка запуска; отмена', async ({ page, request }) => {
    // перезапускаемость: открытые задания прошлых прогонов дают проверке списка
    // «уже открытое задание» у всех — запуск не создаст ничего и поток умрёт
    const auth = await adminLogin(request)
    const staleIds = (await allAssignments(request, auth)).filter((a) =>
      a.kind.startsWith('competency-') && ['pending', 'notified'].includes(a.status))
      .map((a) => a.id)
    await cancelAssignments(request, auth, staleIds)

    await login(page, USERS.admin)
    const launches = new ReassessmentPage(page)
    await launches.openWizard()

    // фильтр по функциональной группе backend: Логинов свободен для запуска.
    // (android не годится с гейтами сотрудника change 3 — отсеиваются целиком:
    // у Дзюбы открытая сессия, у Ковалёва минимальный период, Гриценко некому
    // вести hard — строкой с блоком и без галочки)
    await launches.selectGroup('backend')
    await launches.show()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/08-wizard-check-list.png' })

    // что произойдёт: у запускаемого — состав сессии («самооценка») и состояние
    // «запустится», у пропущенного — причина (черновик запуска, заказчик 16.12)
    const goRow = launches.wizardRow('Логинов Пётр')
    await expect(goRow).toContainText('запустится')
    await expect(goRow).toContainText('самооценка')
    const launchCount = Number(await page.getByTestId('wizard-launch-count').textContent())
    expect(launchCount, 'запустится минимум Логинов').toBeGreaterThanOrEqual(1)

    // запуск через модалку с объектом действия
    await launches.openLaunchConfirm()
    await expect(launches.dialog()).toContainText('Кого:')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/09-launch-modal.png' })
    await launches.confirmLaunch()
    // запуск открывает карточку созданного запуска
    await expect(page).toHaveURL(/\/admin\/reassessment\/\d+$/)
    const launchId = Number((await page.evaluate(() => location.hash)).match(/reassessment\/(\d+)/)![1])
    await expect(launches.card.getByTestId('launch-status')).toHaveText('в работе')
    await expect(launches.counter('tasks')).toBeVisible()

    // крошка-родитель «Запуски» — возврат к списку (ui-rules-guard): пришли не из
    // списка — переход к нему; список перечитан по возврату (KeepAlive), строка
    // нового запуска с прогрессом; массовая отмена незаполненных — из карточки
    await new LayoutPage(page).goBackToParent()
    await expect(launches.launchRow(launchId)).toContainText('выполнено')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/10-launch-row.png' })
    await launches.openLaunch(launchId)
    await launches.openCancel()
    await expect(launches.dialog()).toContainText('открытые задания отменяются')
    await launches.confirmCancel(REASON.launchCancel)
    await expect(page.getByText(`Запуск #${launchId} отменён`)).toBeVisible()
    await expect(launches.card.getByTestId('launch-status')).toHaveText('отменён')

    // лог рассылки: строки со статусами; фильтр по каналу сужает таблицу
    // (уведомления дедупятся «раз в сутки» — на событие запуска полагаться нельзя)
    const outbox = new OutboxPage(page)
    await outbox.open()
    await expect(outbox.firstRow()).toBeVisible()
    await outbox.selectChannel('log')
    await expect(outbox.firstRow()).toContainText('log')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/11-outbox.png' })
    // настройки группы reassessment присутствуют и сохраняются
    const settings = new CycleSettingsPage(page)
    await settings.open()
    await expect(settings.reassessmentSettings).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/12-settings-reassessment.png', fullPage: true })
  })

  test('10.8: реестр заданий — фильтры сужают, отмена через модалку, без права вкладка скрыта', async ({ page }) => {
    // данные: один запуск из 10.5 отменён частично, но реестр покажет историю
    await login(page, USERS.admin)
    const assignments = new AssignmentsPage(page)
    await assignments.open()

    // фильтр по статусу «отменено»
    await assignments.selectStatus('отменено')
    await expect(page.getByText('отменено').first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/13-registry.png' })

    // история задания — окном переходов поверх реестра (ссылка не уводит со страницы):
    // запрос журнала — именно этого задания, в окне — его отмена
    const link = assignments.firstRowTransitions()
    const assignmentId = (await link.getAttribute('data-testid'))!.split('-').at(-1)!
    const registryUrl = page.url()
    const history = page.waitForResponse((r) => {
      if (!r.url().includes('/admin/state-transitions')) return false
      const q = new URL(r.url()).searchParams
      return q.get('entity_type') === 'assignment' && q.get('entity_id') === assignmentId
    })
    await link.click()
    expect((await history).status()).toBe(200)
    const transitions = page.getByTestId('entity-transitions-dialog')
    await expect(transitions).toContainText(`Переходы · Задание #${assignmentId}`)
    await expect(transitions).toContainText('отмен')
    expect(page.url(), 'ссылка не уводит из реестра').toBe(registryUrl)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/13b-registry-transitions.png' })
    await transitions.locator('.p-dialog-close-button').click()
    await expect(transitions).toBeHidden()

    // сброс и отмена открытого задания из строки через окно причины (Ф6)
    await assignments.selectStatus('открыто (уведомлено)')
    const rowCancel = assignments.rowCancel()
    if (await rowCancel.count()) {
      await rowCancel.click()
      await expect(page.getByRole('dialog')).toContainText('Отменить задание')
      await assignments.pickReason(REASON.assignmentCancel)
      await page.getByRole('dialog').getByRole('button', { name: 'Отменить задание', exact: true }).click()
      await expect(page.getByText('Задание отменено')).toBeVisible()
    }
  })

  test('10.10: значок заданий на схеме ревью и строка в info; гайд админки', async ({ page }) => {
    await login(page, USERS.admin)
    // схема переехала в раздел «Стейт-машины» — страница типа цикла
    const sm = new StateMachinesPage(page)
    const assignments = new AssignmentsPage(page)
    await sm.openType('review_cycle')
    // значок задания на каждом переходе, который их создаёт (на стенде таких два):
    // старт сбора ачивок и старт оценок пиров; по значку — info со строкой заданий
    await expect(sm.badge('assignments', 'start_self_review')).toBeVisible()
    await expect(sm.badge('assignments', 'start_peer_review')).toBeVisible()
    await sm.badge('assignments', 'start_self_review').click()
    await expect(sm.pop).toContainText('Создаёт задания:')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/reassessment/14-workflow-badges.png' })
    // вкладка «Задания» — тот же гайд сверху (14.1)
    await assignments.open()
    await expect(assignments.guide).toBeVisible()
  })

  test('10.9: старт цикла создаёт задания карточки; отправка селф-ревью закрывает', async ({ page, request }) => {
    const auth = await adminLogin(request)
    const cycle = await (await request.post('/api/v1/reviews/cycles', {
      headers: auth, data: { name: `e2e assignments ${Date.now()}` },
    })).json()
    // сузить состав цикла до Дзюбы: гейт cycle_start_enabled остаётся включённым
    // (задания карточки и автозапуск переоценки гейтятся вместе, реш. 12.5), но
    // переоценка коснётся одного — свежая оценка Дзюбы и тот скипнется
    const staff = await (await request.get('/api/v1/staff/employees?active=true', {
      headers: auth })).json()
    const others = (staff as { id: number }[]).map((e) => e.id).filter((id) => id !== DZIUBA)
    const exclude = await request.post(
      `/api/v1/reviews/cycles/${cycle.id}/participants/exclude`, {
        headers: auth,
        data: { employee_ids: others, reason: 'Сотрудник не участвует в этом ревью' } })
    expect(exclude.status(), 'исключение остальных участников').toBeLessThan(300)

    // решение до-джойна — предложенное сервером (только из допустимых, order:35):
    // у Дзюбы после ранних тестов файла открыта сессия — прежнее «Зачесть» сервер
    // отклоняет 422 «зачесть нечего»; задание селф-ревью старт создаёт при любом решении
    const report = (await (await request.get(
      `/api/v1/admin/cycles/${cycle.id}/competency-preflight`, { headers: auth })).json()) as
      { rows: { employee_id: number; suggested: string }[] }
    const suggested = report.rows.find((r) => r.employee_id === DZIUBA)!.suggested
    const advance = await request.post(
      `/api/v1/reviews/cycles/${cycle.id}/advance-stage`, {
        headers: auth,
        data: { preflight_decisions: [{ employee_id: DZIUBA, decision: suggested }] },
      })
    expect(advance.status(), `старт: ${await advance.text()}`).toBe(200)

    // у участника появилось задание селф-ревью в хабе
    await login(page, USERS.employee)
    const hub = new AssessmentsHubPage(page)
    const myReview = new MyReviewPage(page)
    await hub.open()
    await expect(page.getByText('Карточка селф-ревью')).toBeVisible()

    // отправка селф-ревью закрывает задание (заполняем все строки черновика,
    // иначе пустая строка достижения валит валидацию отправки)
    await myReview.open()
    const areas = myReview.achievementFields
    for (let i = 0; i < await areas.count(); i++) {
      await myReview.fillAchievement(i, 'E2E: достижение по заданию селф-ревью')
      await myReview.setRating(i, 'выше ожиданий')
    }
    await myReview.submit()
    // анкета уходит руководителю на принятие (change self-review-acceptance):
    // тост «Отправлено»; команда из одного человека — выбор пиров не менялся
    await expect(page.getByText('Отправлено', { exact: true })).toBeVisible()

    // задание закрылось — карточки селф-ревью в хабе больше нет
    await hub.open()
    await expect(page.getByText('Карточка селф-ревью')).toHaveCount(0)

    // убрать за собой: отменить цикл и созданные им задания
    await request.post(`/api/v1/reviews/cycles/${cycle.id}/cancel`, { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
    const reg = await (await request.get('/api/v1/admin/assignments', {
      headers: auth, params: { kind: 'self-review', page_size: 200 },
    })).json()
    const ids = reg.items.filter((a: { context: { cycle_id?: number }; status: string }) =>
      a.context?.cycle_id === cycle.id && ['pending', 'notified'].includes(a.status))
      .map((a: { id: number }) => a.id)
    await cancelAssignments(request, auth, ids)
  })
})

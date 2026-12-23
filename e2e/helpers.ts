import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import type { APIRequestContext, Locator, Page, Response } from '@playwright/test'

/** Тестовые пользователи e2e-мира (dev-режим; сотрудников создаёт scripts/seed_demo.py). */
export const USERS = {
  admin: { email: 'admin@itgri.ru', role: 'admin' },
  // backend-сотрудник с историей разметок по архивной v1 (тестовый мир сида)
  employee: { email: 'backendov_b_b@itgri.ru', role: 'employee' },
  // тимлид Backend — линейный рукль Бэкендова (ссылки руководителей кликабельны)
  lineManager: { email: 'loginov_p_a@itgri.ru', role: 'line-manager' },
}

/** Пресеты причин для подготовки мира и уборки (Ф6: прерывание — только с причиной;
 *  значения — из справочников REASON_DICTIONARIES, api/app/dictionaries/seed.py). */
export const REASON = {
  assignmentCancel: 'Задание создано по ошибке',
  sessionDelete: 'Тестовые данные',
  launchCancel: 'Запуск создан по ошибке',
  forceClose: 'Истёк срок разметки',
} as const

/** Выбор причины в окне ReasonDialog (Ф6): клик по селекту пресета `reason-preset`,
 *  затем option с текстом пресета. Окно открывает действие вызывающего; confirm
 *  неактивен без выбора. Действия-обёртки — в e2e/pages (конвенции POM). */
export async function pickReasonPreset(page: Page, preset: string) {
  await page.getByTestId('reason-preset').click()
  await page.getByRole('option', { name: preset, exact: true }).click()
}

/** Поле «Статус» — множественный выбор (PrimeVue MultiSelect): состав задаётся точно —
 *  лишние снимаются, недостающие выбираются; 'all' — выбрать все варианты поля, [] — ничего.
 *  Т12 (правка заказчика 23.12): состояние списка держит сам фильтр статусов — при
 *  открытии выбраны открытые статусы, пустой состав — все. Возвращает последний ответ
 *  списка (listPath — хвост пути его GET) или null: состав уже такой, запроса не было.
 *  Состав сверяется по факту, клик — по подписи варианта и только по устоявшемуся оверлею:
 *  после клика поле перерисовывается и панель переезжает — захваченные по индексу элементы
 *  уходят, а клик по старой позиции попадает в соседний вариант (23.12, гон [G19]).
 *  Панель закрывается Escape и ждётся закрытой: кнопки у поля без поиска нет, а вкладки
 *  админки живут в DOM одновременно — незакрытая панель смешивает варианты соседних списков. */
export async function setStatuses(page: Page, field: Locator, labels: string[] | 'all',
                                  listPath: string): Promise<Response | null> {
  const overlay = page.locator('.p-multiselect-overlay:visible')
  const options = overlay.locator('[role="option"][aria-label]')
  const wanted = new Set(labels === 'all' ? [] : labels)
  const take = (label: string) => labels === 'all' || wanted.has(label)
  const listed = () => page.waitForResponse((r) => r.request().method() === 'GET'
    && new URL(r.url()).pathname.endsWith(listPath))
  /** панель устояла: рамка та же два интервала подряд */
  const settle = async () => {
    let prev = await overlay.boundingBox()
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(120)
      const next = await overlay.boundingBox().catch(() => null)
      if (next && prev && next.y === prev.y && next.height === prev.height) return
      prev = next
    }
  }
  const state = () => options.evaluateAll((els) => els.map((el) => ({
    label: el.getAttribute('aria-label') ?? '', on: el.getAttribute('aria-selected') === 'true' })))

  await field.click()
  await options.first().waitFor()
  let last: Response | null = null
  let seen = await state()
  for (let guard = 0; ; guard++) {
    const next = seen.find((o) => o.label && o.on !== take(o.label))
    if (!next) break
    if (guard >= 24) throw new Error(`мультивыбор «Статус»: состав не установился — ${JSON.stringify(seen)}`)
    await settle()
    const response = listed()
    await overlay.locator(`[role="option"][aria-label="${next.label}"]`).click()
    // ответ списка — поле перерисуется по нему; запроса может не быть, если клик лишь
    // вернул прежнее значение, — тогда ждун снимается
    const res = await Promise.race([response.catch(() => null), page.waitForTimeout(4000).then(() => null)])
    if (res) last = res
    seen = await state()
  }
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.p-multiselect-overlay'), undefined,
    { timeout: 4000 }).catch(() => {})
  if (!last) return null
  await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(300)
  return last
}

type StaffPreview = { batch_id: number; hr_events: { events: unknown[]; pending: number } | null }

/** Штатный импорт кадровой книги через API (файл из e2e/fixtures); ответ предпросмотра.
 *  Деактивация отсутствующих — настройка пакета: apply параметров не принимает. */
export async function importStaffBook(r: APIRequestContext, auth: { Authorization: string }, file: string,
                                      deactivateMissing = false): Promise<StaffPreview> {
  const preview = await r.post('/api/v1/imports/staff/preview', { headers: auth,
    multipart: { file: { name: file, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `staff preview ${file}: ${await preview.text()}`).toBe(200)
  const body = (await preview.json()) as StaffPreview
  if (deactivateMissing) {
    const saved = await r.patch(`/api/v1/imports/${body.batch_id}/settings`, { headers: auth,
      data: { values: { deactivate_missing: true }, confirmed: true } })
    expect(saved.status(), `staff settings ${file}: ${await saved.text()}`).toBe(200)
  }
  const applied = await r.post(`/api/v1/imports/${body.batch_id}/apply`, { headers: auth })
  expect(applied.status(), `staff apply ${file}: ${await applied.text()}`).toBe(200)
  return body
}

/** Только проверка файла — пакет-черновик (в системе ничего не меняется); id черновика. */
export async function createDraft(r: APIRequestContext, auth: { Authorization: string },
                                  type: string, file: string): Promise<number> {
  const preview = await r.post(`/api/v1/imports/${type}/preview`, { headers: auth,
    multipart: { file: { name: file, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `${type} preview ${file}: ${await preview.text()}`).toBe(200)
  return ((await preview.json()) as { batch_id: number }).batch_id
}

/**
 * Логин через dev-режим без UI: dev-token + me кладём в localStorage
 * (тот же контракт, что у auth.devLogin из LoginView).
 */
export async function login(page: Page, user: { email: string; role: string; external?: boolean }) {
  const tokenResp = await page.request.post('/api/v1/auth/dev-token', {
    data: { email: user.email, role: user.role, ...(user.external ? { external: true } : {}) },
  })
  if (!tokenResp.ok()) throw new Error(`dev-token ${user.email}: HTTP ${tokenResp.status()}`)
  const { access_token } = (await tokenResp.json()) as { access_token: string }
  authToken = access_token
  const meResp = await page.request.get('/api/v1/auth/me', {
    headers: { Authorization: `Bearer ${access_token}` },
  })
  if (!meResp.ok()) throw new Error(`auth/me ${user.email}: HTTP ${meResp.status()}`)
  const me = await meResp.json()
  await page.addInitScript(
    ({ t, m }) => {
      localStorage.setItem('token', t)
      localStorage.setItem('me', JSON.stringify(m))
    },
    { t: access_token, m: me },
  )
}

/** Токен последнего login() — для прямых API-запросов из теста. */
let authToken = ''

export function apiAuth(): { Authorization: string } {
  return { Authorization: `Bearer ${authToken}` }
}

/** Админский заголовок независимо от login() (нужен до захода в UI, например в beforeAll). */
export async function adminAuth(r: Page | APIRequestContext): Promise<{ Authorization: string }> {
  const req = 'request' in r ? r.request : r
  const resp = await req.post('/api/v1/auth/dev-token', {
    data: { email: USERS.admin.email, role: USERS.admin.role },
  })
  const { access_token } = (await resp.json()) as { access_token: string }
  return { Authorization: `Bearer ${access_token}` }
}

/** Заголовки произвольного пользователя (dev-token) — без захода в UI. external —
 *  смена роли «как из внешнего IdP» (без пересчёта сторон): эмуляция для сцен «роль снята». */
export async function userAuth(r: Page | APIRequestContext,
                               user: { email: string; role: string; external?: boolean }) {
  const req = 'request' in r ? r.request : r
  const resp = await req.post('/api/v1/auth/dev-token', { data: user })
  const { access_token } = (await resp.json()) as { access_token: string }
  return { Authorization: `Bearer ${access_token}` }
}

export type StageRow = { type_code: string; covered: number; total: number; missing: string[] }
/** Строка истории сессий ассесмента; полнота по этапам — у активных (change 3 v3). */
export type SessionRow = {
  id: number; goal: string; status: string; closed_at: string | null; approver_user_id: number | null
  /** утверждающий для отображения; null — утверждает администратор (change 3 v5) */
  approver: { id: number; full_name: string } | null
  status_history: { status: string; at: string }[]
  matrix_ids?: number[]
  /** этапы с деактивированным исполнителем — сессия «под угрозой срыва» (change 4) */
  needs_replacement_types?: string[]
  /** стороны сессии; responsibles — ответственные в порядке приоритета, первый —
   *  действующий (change assessment-session-responsibles; админский просмотр) */
  sides: { role: string; type_code: string | null; status: string
           responsibles?: { employee_id: number; full_name: string
                            is_active: boolean; can_assess: boolean }[] | null
           acting_employee_id?: number | null
           at_risk?: boolean
           confirmed_employee_id?: number | null
           confirmed_at?: string
           /** сторона на повторном подтверждении: кого исключили из оценки (change
            *  competency-assessor-reconfirmation) */
           reconfirmation?: { employee_id: number; employee_name: string | null; at: string
             by_name?: string | null; reason_text?: string } | null }[]
  completeness: {
    self: { covered: number; total: number; stages: StageRow[] } | null
    manager: Record<string, { covered: number; total: number }> | null
  } | null
}

export async function sessions(r: APIRequestContext, auth: { Authorization: string },
                               employeeId: number): Promise<SessionRow[]> {
  const resp = await r.get(`/api/v1/competencies/employees/${employeeId}/assessment-sessions`, { headers: auth })
  return (await resp.json()) as SessionRow[]
}

/** Номер версии, на которой открывается карточка сотрудника, — по данным API и
 *  правилу предвыбора (спека change 4): версия снапшота открытой сессии этого типа
 *  (по ней идёт разметка); иначе активная с отметками; иначе версия с последней
 *  оценкой (переходный период); отметок нет — активная. */
export async function preselectedVersion(r: APIRequestContext, auth: { Authorization: string },
                                         employeeId: number, typeCode: string): Promise<number> {
  type Version = { matrix_id: number; version: number; status: string; latest_mark_date: string | null
                   is_visible?: boolean }
  const { versions } = (await (await r.get(
    `/api/v1/competencies/employees/${employeeId}/radar`, { headers: auth, params: { type_code: typeCode } }))
    .json()) as { versions: Version[] }
  // скрытая у сотрудников версия в предвыбор не попадает (change
  // competency-wave-followups); ответ с правами администратора несёт и скрытые
  const visible = versions.filter((v) => v.is_visible !== false)
  const active = visible.find((v) => v.status === 'active')!
  const open = (await sessions(r, auth, employeeId))
    .find((s) => s.status === 'open' || s.status === 'pending_approval')
  const inSession = visible.find((v) => open?.matrix_ids?.includes(v.matrix_id))
  const marked = visible.filter((v) => v.status !== 'active' && v.latest_mark_date)
    .sort((a, b) => b.latest_mark_date!.localeCompare(a.latest_mark_date!))[0]
  return (inSession ?? (active.latest_mark_date ? active : (marked ?? active))).version
}

type RegistryAssignment = {
  id: number; kind: string; status: string; session_id: number | null
  assignee?: { id: number }; subject?: { id: number }
  progress?: { matrices: { matrix_id: number }[] }
}

/** Все строки реестра заданий по фильтру — постранично: страница любого списка
 *  ограничена (типовая обвязка списков, > 200 — 422), «вычитать всё одной
 *  страницей» нельзя. Фильтры — те же параметры, что у вкладки «Задания». */
export async function allAssignments(r: APIRequestContext, auth: { Authorization: string },
                                     params: Record<string, string | number> = {}): Promise<RegistryAssignment[]> {
  const items: RegistryAssignment[] = []
  for (let page = 1; ; page += 1) {
    const res = await r.get('/api/v1/admin/assignments', {
      headers: auth, params: { ...params, page, page_size: 200 } })
    if (res.status() !== 200) throw new Error(`реестр заданий (страница ${page}): HTTP ${res.status()}`)
    const body = (await res.json()) as { items: RegistryAssignment[]; total: number }
    items.push(...body.items)
    if (body.items.length < 200 || items.length >= body.total) return items
  }
}

/** Спек сам готовит себе мир: свежие сессии сотрудника (открытые и закрытые за
 *  последние 35 дн) — hard-delete админом. Более ранние спеки успевают поменять сид
 *  (сброс сессий заданий, новые версии схем, preflight-запуски). Старые остаются — история. */
export async function resetFreshSessions(r: APIRequestContext, auth: { Authorization: string },
                                         employeeId: number) {
  const windowStart = Date.now() - 35 * 86_400_000
  for (const s of await sessions(r, auth, employeeId)) {
    if (s.closed_at && new Date(s.closed_at).getTime() < windowStart) continue
    hardDeleteSession(r, auth, s.id)
  }
  // и отменить его открытые задания по ассесментам прошлых прогонов — иначе висят
  // сиротами в хабе (сессии удалены); реестр отфильтрован по объекту
  const ids = (await allAssignments(r, auth, { subject_id: employeeId }))
    .filter((a) => ['pending', 'notified'].includes(a.status)
      && (a.kind.startsWith('competency-') || a.kind === 'assessment-approval')).map((a) => a.id)
  if (ids.length) await cancelAssignments(r, auth, ids)
}

/** Окончательное удаление сессии (право ROLE_D_COMPETENCY_SESSION) — с причиной. */
export async function hardDeleteSession(r: APIRequestContext, auth: { Authorization: string },
                                        sessionId: number): Promise<void> {
  const del = await r.delete(`/api/v1/competencies/assessment-sessions/${sessionId}`,
    { headers: auth, params: { hard: true }, data: { reason: REASON.sessionDelete } })
  if (del.status() !== 200) {
    throw new Error(`hard-delete сессии ${sessionId}: HTTP ${del.status()} ${await del.text()}`)
  }
}

/** Массовая отмена открытых заданий — одна причина на массу (Т7, Ф6). */
export async function cancelAssignments(r: APIRequestContext, auth: { Authorization: string },
                                        ids: number[]): Promise<void> {
  if (!ids.length) return
  const res = await r.post('/api/v1/admin/assignments/bulk', { headers: auth,
    data: { action: 'cancel', ids, reason: REASON.assignmentCancel } })
  if (res.status() !== 200) {
    throw new Error(`отмена заданий [${ids.join(', ')}]: HTTP ${res.status()} ${await res.text()}`)
  }
}

/** id сотрудника по email — e2e-мир создаётся сидом, id не хардкодятся.
 * Справочник кадров требует ROLE_R_STAFF — зовём админским токеном сами. */
export async function employeeId(r: Page | APIRequestContext, email: string): Promise<number> {
  const req = 'request' in r ? r.request : r
  const q = encodeURIComponent(email.split('@')[0])
  const resp = await req.get(`/api/v1/staff/employees?q=${q}&active=true`, {
    headers: await adminAuth(r),
  })
  const rows = (await resp.json()) as { id: number; email: string }[]
  const found = rows.find((row) => row.email === email) || rows[0]
  if (!found) throw new Error(`сотрудник не найден: ${email}`)
  return found.id
}

/** email сотрудника по id (для dev-входа под действующим стороны). */
export async function staffEmail(r: APIRequestContext, auth: { Authorization: string },
                                 id: number): Promise<string> {
  const rows = (await (await r.get('/api/v1/staff/employees?active=true', { headers: auth }))
    .json()) as { id: number; email: string }[]
  const row = rows.find((e) => e.id === id)
  if (!row) throw new Error(`сотрудник ${id} не найден в кадрах`)
  return row.email
}

/** Действующий manager-стороны типа открытой сессии — кто работает со стороной
 *  (change assessment-session-responsibles); dev-вход под ним — своей ролью:
 *  line — soft, functional — hard. */
export async function sideExecutor(r: APIRequestContext, auth: { Authorization: string },
                                   employeeId: number, sessionId: number,
                                   typeCode: string): Promise<{ email: string; role: string; name: string }> {
  const sess = (await sessions(r, auth, employeeId)).find((s) => s.id === sessionId)!
  const side = sess.sides.find((s) => s.role === 'manager' && s.type_code === typeCode)!
  const id = side.acting_employee_id!
  if (!id) throw new Error(`у стороны ${typeCode} нет действующего`)
  const name = (side.responsibles ?? []).find((x) => x.employee_id === id)?.full_name || `#${id}`
  return {
    email: await staffEmail(r, auth, id),
    role: typeCode === 'hard' ? 'functional-manager' : 'line-manager',
    name,
  }
}

/** Разметить исполнителем все пункты типов схем (API) — уровнем грейда сотрудника. */
export async function markAll(r: APIRequestContext, who: { email: string; role: string },
                              employeeId: number, sessionId: number, types: string[],
                              kind: 'self' | 'manager') {
  const headers = await userAuth(r, who)
  const grade = ((await (await r.get(`/api/v1/staff/employees/${employeeId}`, { headers })).json()) as { grade: string }).grade
  for (const type of types) {
    const rows = (await (await r.get(`/api/v1/competencies/employees/${employeeId}/matrix`,
      { headers, params: { type_code: type } })).json()) as { item_id: number }[]
    for (const row of rows) {
      const mark = await r.post('/api/v1/competencies/marks', { headers, data: {
        employee_id: employeeId, item_id: row.item_id, level: grade, session_id: sessionId,
        assessed_on: new Date().toISOString().slice(0, 10), assessor_kind: kind } })
      // тело ответа — в сообщении: 403 стороны называет причину («…только её действующий
      // ответственный»), по одному статусу её не найти (22.12)
      expect(mark.status(), `отметка ${type}/${row.item_id}: ${await mark.text()}`).toBeLessThan(300)
    }
  }
}

/** Комментарий оценивающего к этапу стороны (change 3 v5: обязателен к завершению,
 *  отдельный на каждый тип; пустой текст — снять комментарий). */
export async function sideComment(r: APIRequestContext, who: { email: string; role: string },
                                  sessionId: number, role: 'self' | 'manager', typeCode: string,
                                  text = 'E2E: комментарий к этапу') {
  const resp = await r.put(`/api/v1/competencies/assessment-sessions/${sessionId}/comment`, {
    headers: await userAuth(r, who), data: { role, type_code: typeCode, comment: text } })
  expect(resp.status(), `комментарий ${role}/${typeCode}: ${await resp.text()}`).toBe(200)
}

/** Подтвердить сторону исполнителем (API): перед подтверждением комментирует каждый
 *  этап стороны (self — все типы снапшота, manager — свой тип). Возвращает статус confirm. */
export async function confirmSide(r: APIRequestContext, who: { email: string; role: string },
                                  employeeId: number, sessionId: number,
                                  role: 'self' | 'manager', typeCode: string | null = null) {
  const s = (await sessions(r, await adminAuth(r), employeeId)).find((x) => x.id === sessionId)!
  const stages = role === 'self'
    ? (s.completeness!.self!.stages.map((st) => st.type_code)) : [typeCode!]
  for (const type of stages) await sideComment(r, who, sessionId, role, type)
  const resp = await r.post(`/api/v1/competencies/assessment-sessions/${sessionId}/confirm`, {
    headers: await userAuth(r, who), data: { role, type_code: typeCode } })
  return resp.status()
}

// — реестр ответственных версии и синхронизация роли (общее спеков ответственных) —

export type Auth = { Authorization: string }
export type Who = { email: string; role: string }

/** Активная soft-версия Backend: снапшот новых сессий берёт её реестр. */
export async function activeSoftMatrix(r: APIRequestContext, auth: Auth): Promise<number> {
  const groups = ((await (await r.get('/api/v1/competencies/schemas', { headers: auth }))
    .json()) as { groups: { type_code: string
      versions: { id: number; version: number; status: string }[] }[] }).groups
  const g = groups.find((x) => x.type_code === 'soft')!
  return g.versions.find((v) => v.status === 'active')!.id
}

/** Действующий цикл — первый активный в списке (новые сверху): тот же выбор, что у
 *  страницы «Сотрудники». `[0]` брать нельзя: спеки оставляют после себя отменённые и
 *  свои циклы (20.12 — запуск цикла из мастера оставил действующий цикл только с Backend,
 *  и пять поздних спек падали на «нужного человека нет в цикле»). */
export async function activeCycle(r: APIRequestContext, auth: Auth): Promise<number> {
  const cycles = (await (await r.get('/api/v1/reviews/cycles', { headers: auth })).json()) as {
    id: number; stage: string }[]
  const cycle = cycles.find((c) => !['closed', 'imported', 'cancelled'].includes(c.stage))
  if (!cycle) throw new Error('в e2e-мире нет действующего цикла')
  return cycle.id
}

/** Реестр типа версии — id в порядке приоритета (первый — действующий). */
export async function registryIds(r: APIRequestContext, auth: Auth, matrixId: number,
                                  type = 'soft'): Promise<number[]> {
  const reg = (await (await r.get(`/api/v1/competencies/schemas/${matrixId}/readiness`,
    { headers: auth })).json()) as { assessors?: Record<string, { employee_id: number }[]> }
  return (reg.assessors?.[type] ?? []).map((a) => a.employee_id)
}

async function addSoftAssessors(r: APIRequestContext, auth: Auth, matrixId: number, ids: number[]) {
  const add = await r.post(`/api/v1/competencies/schemas/${matrixId}/assessors`,
    { headers: auth, data: { type_code: 'soft', employee_ids: ids } })
  expect(add.status(), `реестр soft ← ${ids}: ${await add.text()}`).toBeLessThan(300)
}

async function removeSoftAssessor(r: APIRequestContext, auth: Auth, matrixId: number, id: number) {
  const del = await r.delete(`/api/v1/competencies/schemas/${matrixId}/assessors/soft/${id}`, { headers: auth })
  expect(del.status(), `убрать ${id} из реестра soft: ${await del.text()}`).toBeLessThan(300)
}

/** Реестр soft-версии — точно заданный состав (порядок — как сложился, см. restoreSoftRegistry).
 *  Сначала назначаем недостающих, потом убираем лишних: гейт бэка «последнего
 *  способного не убрать, пока сессии ждут оценку» не должен ловить промежуточное
 *  пустое состояние. */
export async function setSoftRegistry(r: APIRequestContext, auth: Auth,
                                      matrixId: number, ids: number[]) {
  const current = await registryIds(r, auth, matrixId)
  const missing = ids.filter((id) => !current.includes(id))
  if (missing.length) await addSoftAssessors(r, auth, matrixId, missing)
  for (const id of current.filter((id) => !ids.includes(id))) {
    await removeSoftAssessor(r, auth, matrixId, id)
  }
}

/** Реестр soft-версии — как в сиде: состав, порядок (первый — действующий) и подтверждения
 *  вернувшихся. Порядок — порядок назначения (id строк): перестановки в API нет, «Заменить
 *  список» применяет только разницу состава. Кто стоит раньше своего места, убирается и
 *  назначается заново в конец — реестр не пустеет: первый по сиду остаётся на месте. Возврат
 *  одним составом порядка не возвращал — поздние спеки получали действующим запасного (22.12).
 *  Исключение — спекой или перестановкой — переводит подтверждённые исполнителем стороны на
 *  повторное подтверждение: возвращаются нетронутые (прежний исполнитель и дата), изменённые
 *  и подтверждённые преемником остаются; в сиде сторон на повторном подтверждении нет. */
export async function restoreSoftRegistry(r: APIRequestContext, auth: Auth,
                                          matrixId: number, seed: number[]) {
  await setSoftRegistry(r, auth, matrixId, seed)
  for (let i = 0; i < seed.length; i++) {
    const current = await registryIds(r, auth, matrixId)
    for (const id of current.slice(i, current.indexOf(seed[i]!))) {
      await removeSoftAssessor(r, auth, matrixId, id)
      await addSoftAssessors(r, auth, matrixId, [id])
    }
  }
  for (const id of seed) {
    const restored = await r.post(
      `/api/v1/competencies/schemas/${matrixId}/assessors/soft/${id}/restore-confirmations`,
      { headers: auth })
    expect(restored.status(), `подтверждения ← ${id}: ${await restored.text()}`).toBeLessThan(300)
  }
}

/** Роль учётки синхронизируется первым запросом с dev-токеном: роль в токене —
 *  роль в users (для спеков — и «смена роли извне»: вход с другой ролью). Пересчёт
 *  сторон сессий при этом НЕ идёт (ленивая угроза сработает при чтении сессии):
 *  роль действующего оценивающего снимают и возвращают через setRoleAdmin. */
export async function syncRole(r: APIRequestContext, who: Who) {
  await r.get('/api/v1/auth/me', { headers: await userAuth(r, who) })
}

/** Смена роли учётки администратором — путь кнопки «Роль и доступ» (PATCH): с
 *  пересчётом сторон открытых сессий и защитами. */
export async function setRoleAdmin(r: APIRequestContext, auth: { Authorization: string },
                                   userId: number, role: string) {
  const resp = await r.patch(`/api/v1/admin/users/${userId}`, { headers: auth, data: { role } })
  expect(resp.status(), `роль ${userId} → ${role}: ${await resp.text()}`).toBeLessThan(300)
}

/** Уведомления пользователя (in-app) — событие, текст, ссылка. */
export async function notifications(r: APIRequestContext, who: Who) {
  const resp = await r.get('/api/v1/notifications/mine?limit=100', { headers: await userAuth(r, who) })
  return (await resp.json()) as { items: { event: string; body: string; url: string }[] }
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Предпросмотр файла схемы через API. Файл, совпадающий с активными версиями всех своих
 *  пар, черновик импорта не создаёт — ответ без batch_id (приказ 22.12: «файл уже совпадает
 *  с той версией, которая есть»). */
export async function schemaPreview(r: APIRequestContext, auth: Auth, file: string):
    Promise<{ identical: boolean; batch_id: number | null }> {
  const preview = await r.post('/api/v1/imports/competency-schema/preview', {
    headers: auth,
    multipart: { file: { name: file.split('/').pop()!, mimeType: XLSX, buffer: readFileSync(file) } },
  })
  expect(preview.status(), await preview.text()).toBe(200)
  const body = (await preview.json()) as { identical?: boolean; batch_id?: number }
  return { identical: body.identical === true, batch_id: body.batch_id ?? null }
}

export type SchemaPair = { type_code: string; specialty: string }
export type SchemaVersion = { id: number; version: number; status: string; is_visible: boolean }

/** версии пары (тип, роль) из реестра схем */
export async function schemaVersions(r: APIRequestContext, auth: Auth, pair: SchemaPair):
    Promise<SchemaVersion[]> {
  const groups = ((await (await r.get('/api/v1/competencies/schemas', { headers: auth })).json()) as
    { groups: (SchemaPair & { versions: SchemaVersion[] })[] }).groups
  return groups.find((g) => g.type_code === pair.type_code && g.specialty === pair.specialty)?.versions ?? []
}

/** Файл схемы → черновик пары через API (предпросмотр + apply). Файлы перебираются по порядку:
 *  совпавший с активной версией (или не затронувший пару) пропускается — сценарии повторяемы
 *  на одном стеке без пересева. Ни один не дал черновика — null: тест падает на ассерте,
 *  а не пропускается. */
export async function importSchemaDraft(r: APIRequestContext, auth: Auth, files: string[],
                                        pair: SchemaPair): Promise<SchemaVersion | null> {
  for (const file of files) {
    const { identical, batch_id } = await schemaPreview(r, auth, file)
    if (identical || batch_id === null) continue
    const applied = await r.post(`/api/v1/imports/${batch_id}/apply`, { headers: auth })
    expect(applied.status(), await applied.text()).toBe(200)
    const draft = (await schemaVersions(r, auth, pair)).find((v) => v.status === 'draft')
    if (draft) return draft
  }
  return null
}

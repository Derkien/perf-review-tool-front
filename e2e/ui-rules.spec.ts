import { expect, test, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { adminAuth, allAssignments, createDraft, employeeId, login, resetFreshSessions, setStatuses,
  userAuth, USERS } from './helpers'
import { LayoutPage } from './pages/LayoutPage'
import { SelfReviewsPage } from './pages/SelfReviewsPage'
import { SECTION_ROUTES } from './routes'

/**
 * Гон правил интерфейса (openspec: ui-rules-guard) — «НУ ВЫСТАВЬ УЖЕ ГВАРДЫ ПО ДИЗАЙНУ»
 * (заказчик 20.12): каждое правило схемы закрыто проверкой по реестру маршрутов,
 * а не выборочными сценариями.
 *  - «Раздел — одна таблица», «Действия строки — значки», «Скачать таблицу — у каждой»:
 *    обход всех маршрутов (разделы + карточки сущностей + мастера);
 *  - «Кнопка „наверх“»: длинная страница возвращается к началу одной кнопкой;
 *  - «Хлебные крошки — на каждой странице»: «Perf Review › … › страница», последняя —
 *    не ссылка с aria-current="page"; на узком экране — первая и последняя;
 *  - «Крошка — пункт меню» (Н6, G14): каждая крошка-ссылка ведёт на адрес пункта
 *    единого меню, активный пункт виден и подсвечен;
 *  - «Сущность — отдельная страница»: действие первой строки списка ведёт на адрес
 *    глубже списка, без панели сущности на странице списка;
 *  - «Число в таблице — ссылка на отфильтрованный список»: пометка фильтра живёт
 *    в адресе, переживает обновление, снимается;
 *  - «Блоки с текстом — с внутренними отступами»: рамка/подложка — не ближе 12 px;
 *  - «Окно — в границах экрана»: реестр окон, замер при 390×844 и 1280×720;
 *  - «Право раньше запроса» (Ф2, G15): тур по меню роли без админ-прав — ни одного
 *    отказа API и тоста ошибки;
 *  - «Страницы с входом из шапки — не пункты меню» (Н11, G16);
 *  - «Диплинк приёмки» (П6, G17): ссылка входит под ролью и открывает раздел ссылки;
 *  - «Графики — в границах своего блока» (К16, G18).
 * Обход под администратором; таблицы и окна в body не в счёт. Цепочки возврата и
 * редиректы старых адресов — e2e/navigation-chain.spec.ts.
 */

/** действие, текст в колонке действий и маршрут — для отчёта о нарушении */
type Offence = { route: string; table: string; text: string }

const SHOT_DIR = 'e2e/screenshots/ui-rules'

/** страницы направления импорта: подпись сущности в крошке — не document.title */
const DIRECTION_ROUTES = new Set(['/imports/staff', '/imports/traffic'])

/** реестр «список → сущность»: действие первой строки ведёт на адрес глубже адреса
 *  списка; на странице списка нет панели сущности. crumb — индекс крошки раздела
 *  в тропе сущности (у импорта раздел глубже: «Perf Review › Импорт данных › направление
 *  › пакет»); draft — клик открывает черновик-мастер, его удаляем за собой.
 *  action — селектор действия строки (префиксы полей фильтра не подхватывать:
 *  «launch-» ловил фильтр вида запуска, а не строку) */
const LISTS: { list: string; action: string; deeper: RegExp; section: string; crumb?: number; draft?: boolean }[] = [
  // единый реестр пакетов всех направлений (change ui-rules-guard): список и карточка —
  // один раздел «Импорт данных», крошки «Perf Review › Импорт данных › <пакет>»
  { list: '/imports', action: '[data-testid^="import-open-"]', deeper: /\/imports\/[a-z-]+\/\d+/, section: 'Импорт данных' },
  { list: '/admin/positions', action: '[data-testid^="position-open-"]', deeper: /\/admin\/positions\/\d+/, section: 'Должности' },
  { list: '/admin/amt', action: '[data-testid^="amt-open-"]', deeper: /\/admin\/amt\/\d+/, section: 'Должности АМТ' },
  { list: '/admin/schemas', action: '[data-testid^="matrix-open-"]', deeper: /\/admin\/schemas\/[^/?#]+/, section: 'Матрицы компетенций' },
  // у черновика действие «Продолжить», у запуска — «Открыть»: оба ведут глубже списка
  { list: '/admin/reassessment', action: '[data-testid^="launch-open-"], [data-testid^="launch-continue-"]', deeper: /\/admin\/reassessment\/(new|\d+)/, section: 'Запуски' },
  { list: '/admin/cycle-launch', action: '[data-testid^="cycle-launch-continue-"], [data-testid^="cycle-launch-open-"]', deeper: /\/admin\/cycle-launch\/(\d+|new\?draft=\d+)/, section: 'Запуски циклов', draft: true },
  { list: '/admin/dictionaries', action: '[data-testid^="dict-open-"]', deeper: /\/admin\/dictionaries\/[^/?#]+/, section: 'Справочники' },
  { list: '/imports/staff', action: '[data-testid^="import-open-"]', deeper: /\/imports\/staff\/\d+/, section: 'Импорт данных' },
  { list: '/imports/traffic', action: '[data-testid^="import-open-"]', deeper: /\/imports\/traffic\/\d+/, section: 'Импорт данных' },
  { list: '/staff', action: '[data-testid="staff-act-profile"]', deeper: /\/staff\/\d+/, section: 'Сотрудники' },
  { list: '/calibration', action: '[data-testid^="calibration-open-"]', deeper: /\/calibration\/\d+/, section: 'Калибровки' },
]

/** реестр «число-сводка — ссылка на отфильтрованный список» (Т5): селектор числа-ссылки,
 *  адрес списка с фильтром в query, поле фильтра в блоке фильтров таблицы-приёмника
 *  (значение пришло ссылкой — стоит полем, обновление сохраняет, крестик селекта снимает)
 *  и имя параметра адреса */
const NUMBER_LINKS: { list: string; number: string; deeper: RegExp; filter: string; param: string }[] = [
  { list: '/admin/positions', number: '[data-testid^="position-employees-"][href]',
    deeper: /^.*\/staff\?position=\d+$/, filter: 'staff-position-filter', param: 'position' },
  { list: '/admin/amt', number: '[data-testid^="amt-positions-"][href]',
    deeper: /^.*\/admin\/positions\?amt=\d+$/, filter: 'filter-position-amt', param: 'amt' },
]

/** страницы без пункта в левом меню: «Моё ревью» — диплинк из заданий (Н9),
 *  «Уведомления» и «Журнал ошибок» — вход из шапки (Н11), «Мои права» — кнопка в шапке
 *  (Н11); крошка-пункт меню не проверяется */
const NO_MENU_ROUTES = ['/my-review', '/notifications', '/errors', '/my-rights']

/** подпись отрисованной страницы: заголовок вкладки, начало main, текст крошек */
const pageSig = () => JSON.stringify([
  document.title,
  (document.querySelector('main')?.innerHTML ?? '').slice(0, 300),
  document.querySelector('[data-testid="breadcrumbs"]')?.textContent ?? '',
])

async function open(page: Page, route: string) {
  // тот же адрес — перехода нет, перерисовки ждать нечего: иначе каждое повторное открытие
  // сжигало бы таймаут ([G10] окна реестра: много окон на одном маршруте × два вьюпорта —
  // 57 с → 3,1 мин, 22.12)
  const same = await page.evaluate(() => location.hash).catch(() => '') === `#${route}`
  const before = same ? null : await page.evaluate(pageSig).catch(() => '')
  await page.goto(`/#${route}`)
  // переход — смена хэша без перезагрузки документа: ждём первой перерисовки вида
  if (before !== null) await page.waitForFunction((b) => JSON.stringify([
    document.title,
    (document.querySelector('main')?.innerHTML ?? '').slice(0, 300),
    document.querySelector('[data-testid="breadcrumbs"]')?.textContent ?? '',
  ]) !== b, before, { timeout: 8000 }).catch(() => {})
  // сеть не всегда затихает (поллинг, повторные загрузки) — bounded, чтобы гон не висел
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
  // маска загрузки таблицы — иначе пустая таблица не успела собраться
  await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(300)
  // где стоим: ушедшая страница может вернуть приложение назад поздним router.replace
  // (22.12: мастер запуска дописал ?draft=N уже после ухода на /dashboard — гоны читали
  // его крошки как крошки дашборда). Не та страница — падать здесь, назвав адрес
  const at = await page.evaluate(() => location.hash).catch(() => '?')
  if (route !== '/') expect(at.split('?')[0], `open(${route}): стоим на ${at}`).toBe(`#${route.split('?')[0]}`)
}

/** график маршрута рисуется после данных: чем его дождаться перед замером [G18].
 *  На карточке калибровки без разметок холста нет — ждём либо его, либо заполнитель пакета
 *  «нет разметок»: оба приходят с данными, таймаут в ожидании не участвует (22.12: ожидание
 *  одного холста выгорало 15 с на каждом посещении такой карточки) */
const CHART_WAIT: [RegExp, string][] = [
  [/\/comp$/, 'main canvas'],                       // радар сотрудника (ECharts)
  [/^\/calibration\/\d+$/, 'main canvas, main .muted:has-text("нет разметок")'],  // карточка калибровочной сессии
  [/^\/admin\/state-machines$/, 'main .sm-svg .sm-node'],  // схема переходов
]

/** id сущности из тестида действия первой строки списка — адреса не хардкодятся */
async function firstRowId(page: Page, list: string, prefix: string): Promise<string> {
  await open(page, list)
  const el = page.locator(`[data-testid^="${prefix}"]`).first()
  await el.waitFor({ timeout: 15000 })
  return (await el.getAttribute('data-testid'))!.slice(prefix.length)
}

async function deleteCycleDrafts(request: APIRequestContext, ids: number[]) {
  const auth = await adminAuth(request)
  for (const id of ids) {
    const del = await request.delete(`/api/v1/admin/cycle-launch/drafts/${id}`, { headers: auth })
    expect(del.status(), `удаление за собой черновика цикла ${id}`).toBeLessThan(300)
  }
}

async function deleteCalibrationDrafts(request: APIRequestContext, ids: number[]) {
  const auth = await adminAuth(request)
  for (const id of ids) {
    const del = await request.delete(`/api/v1/calibration/drafts/${id}`, { headers: auth })
    expect(del.status(), `удаление за собой черновика калибровки ${id}`).toBeLessThan(300)
  }
}

/** за собой: черновики мастеров (цикл, калибровка, импорт), затем — цикл запуска */
async function cleanupDeep(request: APIRequestContext,
                           deep: Awaited<ReturnType<typeof collectDeepRoutes>>) {
  await deleteCycleDrafts(request, deep.cycleDrafts)
  await deleteCalibrationDrafts(request, deep.calibrationDrafts)
  await deleteImportDrafts(request, deep.importDrafts)
  await cancelCycles(request, deep.cycleIds)
}

/** cycles сида в разделе «Запуски циклов» не числятся (мир начинается с пустого списка):
 *  гон поднимает свой запуск API — черновик с полным составом, блокирующих исключаем
 *  с причиной, запуск. Цикл остаётся в подготовке — отменить за собой (cancelCycles). */
async function launchCycleLaunch(request: APIRequestContext, auth: { Authorization: string }):
Promise<{ id: number; cycleId: number }> {
  const selection = { org_unit_ids: [], functional_groups: [], grades: [], position_ids: [], employee_ids: [] }
  // сервер перепроверяет настройки запуска (доработка 20.12, З.4): период целиком
  // и дедлайны по порядку стадий внутри периода — без них запуск 422
  const settings = { name: `Цикл e2e-гвардов ${Date.now()}`, period_start: '2027-01-01',
    period_end: '2027-06-30',
    stage_deadlines: { preparation: '2027-01-15', 'self-review': '2027-02-01',
                       'peer-review': '2027-03-01', 'leader-assessment': '2027-04-01',
                       calibration: '2027-05-01', decision: '2027-06-15' } }
  let excluded: { employee_id: number; reason: string }[] = []
  // тело черновика обязательным целиком (selection/excluded/settings)
  const created = await request.post('/api/v1/admin/cycle-launch/drafts',
    { headers: auth, data: { selection, excluded, settings } })
  expect(created.status(), `создание черновика запуска: ${await created.text()}`).toBeLessThan(300)
  const draft = await created.json() as { id: number }
  for (let i = 0; i < 60; i++) {
    const check = await (await request.post('/api/v1/admin/cycle-launch/check',
      { headers: auth, data: { selection, excluded } })).json() as { blocking: { employee_ids: number[] }[] }
    const fresh = [...new Set(check.blocking.flatMap((b) => b.employee_ids))]
      .filter((id) => !excluded.some((e) => e.employee_id === id))
    if (!fresh.length) break
    excluded = [...excluded, ...fresh.map((id) => ({ employee_id: id, reason: 'e2e-гон: вне запуска' }))]
  }
  const saved = await request.put(`/api/v1/admin/cycle-launch/drafts/${draft.id}`, { headers: auth,
    data: { selection, excluded, settings } })
  expect(saved.status(), `сохранение черновика запуска: ${await saved.text()}`).toBeLessThan(300)
  const launched = await request.post('/api/v1/admin/cycle-launch/launch',
    { headers: auth, data: { draft_id: draft.id } })
  expect(launched.status(), `запуск цикла: ${await launched.text()}`).toBeLessThan(300)
  const out = await launched.json() as { launch_id: number; cycle_id: number }
  return { id: out.launch_id, cycleId: out.cycle_id }
}

/** цикл, поднятый гоном, отменяется тем же путём (гигиена e2e-мира) */
async function cancelCycles(request: APIRequestContext, ids: number[]) {
  const auth = await adminAuth(request)
  for (const id of ids) {
    const c = await request.post(`/api/v1/reviews/cycles/${id}/cancel`, { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
    expect(c.status(), `отмена за собой цикла ${id}: ${await c.text()}`).toBeLessThan(300)
  }
}

/** Калибровочная сессия гона: ручного создания нет (change calibration-session-management) —
 *  черновик API с предложением состава, один готовый бакет (ведущий, дата, участники помимо
 *  ведущего), запуск. Сессия остаётся в цикле запуска (DELETE в API нет); цикл отменяется
 *  за собой. */
type CalBucket = { zone: string; employee_ids: number[]; participant_ids: number[];
  host_user_id: number | null; scheduled_at: string | null }
async function createCalibrationSession(request: APIRequestContext,
                                        auth: { Authorization: string }, cycleId: number,
                                        past = false): Promise<number> {
  const created = await request.post('/api/v1/calibration/drafts', { headers: auth, data: { cycle_id: cycleId } })
  expect(created.status(), `черновик калибровки: ${await created.text()}`).toBeLessThan(300)
  const draft = (await created.json()) as { id: number; buckets: CalBucket[] }
  const me = await (await request.get('/api/v1/auth/me', { headers: auth })).json() as { id: number }
  const bucket = draft.buckets.find((b) => b.employee_ids.length > 0 && b.host_user_id)
  if (!bucket) throw new Error('в черновике калибровки нет бакета с калибруемыми и ведущим')
  // ведущий — предложенный зоной; администратор гона — второй участник (без него запуск
  // отклоняется: «нет участников помимо ведущего»); дата — через час, past — минуту назад
  // (джоба откроет сессию сама, до минуты)
  const ready: CalBucket = { ...bucket, participant_ids: [...new Set([...bucket.participant_ids, me.id])],
    scheduled_at: new Date(Date.now() + (past ? -60_000 : 3_600_000)).toISOString() }
  const saved = await request.patch(`/api/v1/calibration/drafts/${draft.id}`, { headers: auth,
    data: { buckets: [ready], confirmed_step: 'check' } })
  expect(saved.status(), `бакет черновика калибровки: ${await saved.text()}`).toBeLessThan(300)
  const launched = await request.post(`/api/v1/calibration/drafts/${draft.id}/launch`, { headers: auth })
  expect(launched.status(), `запуск черновика калибровки: ${await launched.text()}`).toBeLessThan(300)
  return ((await launched.json()) as { sessions: { id: number }[] }).sessions[0]!.id
}

async function deleteImportDrafts(request: APIRequestContext, ids: number[]) {
  const auth = await adminAuth(request)
  for (const id of ids) {
    const del = await request.delete(`/api/v1/imports/${id}`, { headers: auth })
    expect(del.status(), `удаление за собой черновика импорта ${id}`).toBeLessThan(300)
  }
}

/** Глубокие маршруты: карточки сущностей (адрес — из первой строки списка), страница
 *  пакета импорта (черновик и применённый), мастера (запуск цикла, черновик калибровки).
 *  Мастер цикла создаёт черновик при входе, черновики импорта и калибровки создаём API —
 *  все удаляются за собой; карточка запуска цикла — свой запуск API (цикл отменяется за
 *  собой); карточка калибровочной сессии — запущенный черновик в том же цикле. */
async function collectDeepRoutes(page: Page, request: APIRequestContext):
Promise<{ routes: string[]; cycleDrafts: number[]; calibrationDrafts: number[]; importDrafts: number[];
  cycleIds: number[] }> {
  const routes: string[] = []
  routes.push(`/admin/positions/${await firstRowId(page, '/admin/positions', 'position-open-')}`)
  routes.push(`/admin/amt/${await firstRowId(page, '/admin/amt', 'amt-open-')}`)
  routes.push(`/admin/schemas/${await firstRowId(page, '/admin/schemas', 'matrix-open-')}`)
  routes.push(`/admin/reassessment/${await firstRowId(page, '/admin/reassessment', 'launch-open-')}`)
  const auth = await adminAuth(request)
  const launch = await launchCycleLaunch(request, auth)
  routes.push(`/admin/cycle-launch/${launch.id}`)
  routes.push(`/admin/dictionaries/${await firstRowId(page, '/admin/dictionaries', 'dict-open-')}`)
  routes.push(`/calibration/${await createCalibrationSession(request, auth, launch.cycleId)}`)
  // мастер черновика калибровки — свой черновик: открывается на подтверждённом этапе
  const calDraft = await request.post('/api/v1/calibration/drafts', { headers: auth, data: { cycle_id: launch.cycleId } })
  expect(calDraft.status(), `черновик калибровки: ${await calDraft.text()}`).toBeLessThan(300)
  const calibrationDraft = ((await calDraft.json()) as { id: number }).id
  routes.push(`/calibration/drafts/${calibrationDraft}`)
  const empId = await employeeId(request, USERS.employee.email)
  routes.push(`/staff/${empId}`, `/staff/${empId}/comp`)
  // карточка роли (change access-role-cards) — список «Роли» → карточка по коду роли
  routes.push('/admin/roles/line-manager')
  // история сессии ассесмента (change session-history): страница-агрегат по первой
  // открытой сессии сотрудника сида — лента журнала, аудита и отметок
  const empSessions = await (await request.get(
    `/api/v1/competencies/employees/${empId}/assessment-sessions`, { headers: auth })).json() as { id: number }[]
  if (empSessions[0]) routes.push(`/sessions/${empSessions[0].id}`)
  // статья FAQ (change faq): первая статья списка — по адресу /faq/<id>
  await open(page, '/faq')
  await page.locator('[data-testid="faq-item"]').first().click()
  routes.push(new URL(page.url()).hash.slice(1))
  // применённый пакет: /imports/<тип>/<id> — статус не «draft». Из нескольких — с кадровыми
  // событиями: карточки событий (HrEventsBlock) открываются только у такого пакета; первый
  // попавшийся применённый (список — по убыванию номера) мог оказаться без них — К2 не проверял.
  // список — рабочая обвязка (Т12): {items, counts}; без state — все пакеты, как прежде
  const body = await (await request.get('/api/v1/imports', { headers: auth })).json() as {
    items: { id: number; type: string; status: string; events: number }[] }
  const done = body.items.filter((b) => b.status !== 'draft')
  const applied = done.find((b) => b.events > 0) ?? done[0]
  if (applied) routes.push(`/imports/${applied.type}/${applied.id}`)
  // черновик пакета и мастер запуска цикла — свои, за собой удаляем
  const importDraft = await createDraft(request, auth, 'staff', 'staff-qg-ok.xlsx')
  routes.push(`/imports/staff/${importDraft}`)
  await open(page, '/admin/cycle-launch/new')
  // мастер создаёт черновик при входе и дописывает ?draft=N уже ответом: уйти раньше — и
  // поздний router.replace мастера вернёт приложение сюда со следующего маршрута обхода
  // (22.12, четыре стека: «/dashboard» с тремя крошками мастера); черновик без адреса
  // оставался бы в мире сиротой. Дождаться адреса с черновиком
  await page.waitForURL(/draft=\d+/, { timeout: 30_000 })
  const cycleDraft = Number(page.url().match(/draft=(\d+)/)?.[1] ?? 0)
  if (cycleDraft) routes.push(`/admin/cycle-launch/new?draft=${cycleDraft}`)
  routes.push('/admin/reassessment/new') // мастер переоценки черновика при входе не создаёт
  return { routes, cycleDrafts: cycleDraft ? [cycleDraft] : [], calibrationDrafts: [calibrationDraft],
    importDrafts: [importDraft], cycleIds: [launch.cycleId] }
}

/** видимые таблицы содержимого: в main (окна телепортируются в body) */
const tables = (page: Page) => page.locator('main .p-datatable:visible')

/** проба внимания таблиц маршрута ([G19]): у каждой видимой таблицы main — объявление
 *  каркаса (data-attention на .app-table) и нет ли отдельной плашки состояния — кнопки
 *  с подписью ровно «Открытые» / «Закрытые» (заказчик 23.12: «не выводил бы отдельные три
 *  чипсины - это перегружает интерфейс»): состояние списка держит фильтр статусов */
function attentionProbe(page: Page): Promise<{ table: string; attention: string | null;
  stateChip: string | null; exempt: string | null }[]> {
  return page.evaluate(() => Array.from(document.querySelectorAll('main .p-datatable'))
    .filter((el) => (el as HTMLElement).checkVisibility?.() ?? (el as HTMLElement).offsetParent !== null)
    .map((el) => {
      const frame = el.closest('.app-table')
      return {
        table: frame?.getAttribute('data-testid') ?? el.getAttribute('data-testid') ?? '',
        attention: frame?.getAttribute('data-attention') ?? null,
        stateChip: Array.from(frame?.querySelectorAll<HTMLElement>('[aria-pressed]') ?? [])
          .map((b) => (b.innerText ?? '').split('·')[0]!.trim())
          .find((t) => t === 'Открытые' || t === 'Закрытые') ?? null,
        exempt: frame?.getAttribute('data-attention-exempt') ?? null,
      }
    }))
}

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

type PaddingOffence = { route: string; where: string; pad: string; text: string }

/** Текст в блоке с рамкой или непрозрачной подложкой ближе 12 px к границе — нарушение
 *  (openspec ui-rules-guard «Блоки с текстом — с внутренними отступами»). Компактные
 *  элементы схемы не проверяются: ячейки и заголовки таблиц, кнопки, ссылки-«пилюли»,
 *  теги и чипы, пункты меню и вкладки, поля ввода, сами крошки. Сообщения PrimeVue —
 *  отдельно по .p-message-content: подложка у обёртки, паддинг несёт содержание. */
async function paddingOffences(page: Page, route: string): Promise<PaddingOffence[]> {
  return page.evaluate((route) => {
    const main = document.querySelector('main')
    if (!main) return []
    const SELF_OFF = 'button,a,[role="button"],.p-button,.p-tag,.p-chip,.fchip,.value-chip,' +
      '.p-togglebutton,.p-tab,.p-step,.p-badge,.p-avatar,i,svg,span.pi,label,td,th,' +
      'input,textarea,select,.p-inputtext,.p-select,.p-textarea,.p-checkbox,.p-radiobutton,' +
      '.p-toggleswitch,.p-datepicker,.p-inputnumber,.p-fileupload,.p-icon-field,.p-inputgroup,' +
      '.p-paginator,.p-progressbar,.crumbs,.topbar-count,.level-no,' +
      '[data-testid="breadcrumbs"]'
    const CONTEXT_OFF = '.p-datatable,.p-paginator,.p-toast,.p-dialog,.crumbs,.p-step,.p-tablist,.fchip,.value-chip'
    const offences: { where: string; pad: string; text: string }[] = []
    // бюджет на маршрут: тяжёлые страницы (мастера) не должны подвесить гон
    const deadline = Date.now() + 20_000
    // видимость — нативным checkVisibility (без layout-flush: на страницах с анимациями
    // спиннеров offsetParent на каждый узел давал минуты принудительных релайаутов)
    const visible = (el: Element) => {
      try { return (el as HTMLElement).checkVisibility?.() ?? (el as HTMLElement).offsetParent !== null } catch { return false }
    }
    for (const el of Array.from(main.querySelectorAll('*'))) {
      if (Date.now() > deadline) break
      if (!visible(el)) continue
      if (el.closest(CONTEXT_OFF)) continue
      if (el.matches(SELF_OFF)) continue
      const s = getComputedStyle(el)
      const border = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth]
        .some((v) => parseFloat(v) > 0)
      const bg = s.backgroundColor !== 'transparent' && !/,\s*0\)$/.test(s.backgroundColor)
      if (!border && !bg) continue
      // текст «свой»: прямой текстовый узел или прямой ребёнок p/ul/ol/h2/h3/li —
      // блоки, чей текст обёрнут во вложенные контейнеры (p-card с легендой графика),
      // отвечают внутренними блоками со своими отступами
      const bears = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim())
        || Array.from(el.children).some((c) => /^(p|ul|ol|h2|h3|li)$/i.test(c.tagName))
      if (!bears) continue
      // контейнер-обёртка (p-steppanel над steppanel-content): отступ несёт единственный
      // ребёнок без собственной рамки/подложки — меряем его, но только когда сама
      // рамка отступа не несёт (рамка с полями ≥ 12 px уже держит текст от границы)
      let target: Element = el
      if (el.children.length === 1
        && [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].some((v) => parseFloat(v) < 11.5)) {
        const kid = el.children[0]!
        const ks = getComputedStyle(kid)
        const kidBoxy = [ks.borderTopWidth, ks.borderRightWidth, ks.borderBottomWidth, ks.borderLeftWidth]
          .some((v) => parseFloat(v) > 0)
          || (ks.backgroundColor !== 'transparent' && !/,\s*0\)$/.test(ks.backgroundColor))
        if (!kidBoxy) target = kid
      }
      const ts = getComputedStyle(target)
      const t = parseFloat(ts.paddingTop); const r = parseFloat(ts.paddingRight)
      const b = parseFloat(ts.paddingBottom); const l = parseFloat(ts.paddingLeft)
      if ([t, r, b, l].some((v) => v < 11.5)) {
        const cls = String(el.className).split(' ')[0] ?? ''
        offences.push({ where: `${el.tagName.toLowerCase()}.${cls}`, pad: `${t}/${r}/${b}/${l}`,
          text: (el.textContent ?? '').trim().slice(0, 60) })
      }
    }
    for (const c of Array.from(main.querySelectorAll('.p-message .p-message-content'))) {
      if (!visible(c)) continue
      const s = getComputedStyle(c)
      const t = parseFloat(s.paddingTop); const r = parseFloat(s.paddingRight)
      const b = parseFloat(s.paddingBottom); const l = parseFloat(s.paddingLeft)
      if ([t, r, b, l].some((v) => v < 11.5)) {
        offences.push({ where: '.p-message-content', pad: `${t}/${r}/${b}/${l}`,
          text: (c.textContent ?? '').trim().slice(0, 60) })
      }
    }
    return offences.map((o) => ({ route, ...o }))
  }, route)
}

/** Панели ступеней мастеров (К2; приказ 22.12: «прижаты к низу к низу без отступов…
 *  Поищи, где еще есть косяки такого плана… больше не допускай»): первый и последний видимый
 *  ребёнок серой панели (.p-steppanel) — ≥ 12 px от её краёв. Замер геометрией, а не
 *  CSS-паддинга: отступ бывает полями детей. 22.12: правило мастера было мёртвым (класса
 *  .p-steppanel-content в DOM нет), а гвард ослеп — панель стояла в SELF_OFF. */
async function steppanelOffences(page: Page, route: string): Promise<PaddingOffence[]> {
  return page.evaluate((route) => {
    const main = document.querySelector('main')
    if (!main) return []
    const visible = (el: Element) => {
      try { return (el as HTMLElement).checkVisibility?.() ?? (el as HTMLElement).offsetParent !== null } catch { return false }
    }
    const offences: { where: string; pad: string; text: string }[] = []
    for (const panel of Array.from(main.querySelectorAll<HTMLElement>('.p-steppanel')).filter(visible)) {
      const kids = Array.from(panel.children).filter(visible)
      const pr = panel.getBoundingClientRect()
      const first = kids[0]
      const last = kids[kids.length - 1]
      if (first) {
        const gap = first.getBoundingClientRect().top - pr.top
        if (gap < 11.5) {
          offences.push({ where: 'первый элемент ступени прижат к верху панели', pad: `${gap.toFixed(1)} px`,
            text: (first.textContent ?? '').trim().slice(0, 60) })
        }
      }
      if (last) {
        const gap = pr.bottom - last.getBoundingClientRect().bottom
        if (gap < 11.5) {
          offences.push({ where: 'последний элемент ступени прижат к низу панели', pad: `${gap.toFixed(1)} px`,
            text: (last.textContent ?? '').trim().slice(0, 60) })
        }
      }
    }
    return offences.map((o) => ({ route, ...o }))
  }, route)
}

/** реестр окон: название, адрес, как открыть, локатор окна */
type WinSpec = { name: string; route: string; open: (p: Page) => Promise<void>; dialog: (p: Page) => Locator }

const pdialog = (p: Page) => p.locator('.p-dialog:visible')

/** открыть окно, замерить геометрию против вьюпорта, закрыть (Esc, крестик, — иначе
 *  перезагрузка: модалка не должна переживать соседа) */
async function measureWindow(page: Page, win: WinSpec, w: number, h: number) {
  await open(page, win.route)
  await win.open(page)
  const dlg = win.dialog(page)
  await dlg.waitFor({ timeout: 15000 })
  const problems: string[] = []
  const box = await dlg.boundingBox()
  if (!box) problems.push('у окна нет геометрии (boundingBox пуст)')
  else {
    if (box.x < -0.5 || box.y < -0.5) problems.push(`левый/верхний край вне экрана: x=${box.x}, y=${box.y}`)
    if (box.x + box.width > w + 0.5) problems.push(`правый край ${Math.round(box.x + box.width)} > ${w}`)
    if (box.y + box.height > h + 0.5) problems.push(`нижний край ${Math.round(box.y + box.height)} > ${h}`)
    if (box.width > 0.94 * w + 0.5) problems.push(`ширина ${Math.round(box.width)} > 94% экрана (${Math.round(0.94 * w)})`)
  }
  const scroll = await dlg.locator('.p-dialog-content').first()
    .evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth })).catch(() => null)
  if (scroll && scroll.sw > scroll.cw + 1) {
    problems.push(`содержание шире окна: scrollWidth ${scroll.sw} > clientWidth ${scroll.cw}`)
  }
  expect(problems, `${win.name} при ${w}×${h} (${page.url()})`).toEqual([])
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  if (await dlg.isVisible().catch(() => false)) {
    await dlg.locator('.p-dialog-close-button').click({ timeout: 8000 }).catch(() => {})
    await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  }
  if (await dlg.isVisible().catch(() => false)) await page.reload()
}

/** Пробы крошек маршрута — данные [G06]: все чтения тропы, что делал цикл гона,
 *  снятые сценой без ассертов (правила сверяет [G06] по пробе). */
type CrumbsProbe = {
  route: string
  dashboard: boolean
  visible: boolean
  count: number
  firstText: string
  firstHref: string | null
  midHrefs: (string | null)[]
  lastText: string
  lastHref: string | null
  lastAria: string | null
  title: string
  clickLeftAdmin: boolean | null // клик по первой крошке увёл из /admin (админ-разделы)
}

/** Пробы меню маршрута — данные [G14]: ссылки-крошки (индекс, путь) и активный пункт */
type MenuProbe = { route: string; links: { i: number; path: string }[]; current: number; currentVisible: boolean }

/** Реестр сцены обхода: восемь гонов ([Gxx]) делали один и тот же обход маршрутов
 *  восемь раз (45 % прогона e2e, ретро 22.12) — теперь один обход собирает данные
 *  всех по-маршрутных проверяльщиков, каждый гон сверяет свой список с прежними
 *  текстами ожиданий. */
const tour = {
  tables: { seen: 0, many: [] as string[] },
  filters: { bare: [] as string[], exempt: new Map<string, Set<string>>() },
  actions: { seen: 0, texts: [] as Offence[] },
  export: { seen: 0, missing: [] as { route: string; table: string }[] },
  crumbs: [] as CrumbsProbe[],
  menu: [] as MenuProbe[],
  padding: [] as PaddingOffence[],
  charts: { seen: 0, routes: [] as string[], offences: [] as string[] },
  // [G19]: объявление внимания у каждой таблицы маршрута; очередь с плашками состояния,
  // открывшаяся не на «Открытых»
  attention: { seen: 0, undeclared: [] as string[], stateChips: [] as string[],
    exempt: new Map<string, Set<string>>() },
}

/** Проба маршрута для [G06] и [G14]: те же чтения крошек и меню, что в циклах гонов,
 *  без ассертов. Для админ-разделов — клик по первой крошке: записан факт ухода из
 *  /admin (ждём, как ждал expect.poll гона). Чтения — до клика: он уводит со страницы. */
async function probeCrumbsAndMenu(page: Page, route: string):
Promise<{ crumbs: CrumbsProbe; menu: MenuProbe | null }> {
  const layout = new LayoutPage(page)
  const base = route.split('?')[0]!
  // toHaveText нормализовал пробелы — плоский текст пробы сравнивается так же
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  const count = await layout.crumbCount()
  const hrefs: (string | null)[] = []
  for (let i = 0; i < count; i++) hrefs.push(await layout.crumb(i).getAttribute('href'))
  const last = count > 0 ? layout.crumb(count - 1) : null
  const firstText = count > 0 ? flat(await layout.crumb(0).innerText()) : ''
  const lastText = last ? flat(await last.innerText()) : ''
  const lastAria = last ? await last.getAttribute('aria-current') : null
  const title = flat((await page.title()).replace(/ — Perf Review Tool$/, ''))
  const visible = await layout.crumbs.isVisible()
  // страницы без пункта меню (Н9/Н11): нет пункта — нет и подсветки, [G14] их не проверял
  const noMenu = NO_MENU_ROUTES.includes(base)
  const currentSel = '[data-testid="main-menu"] .p-panelmenu-item.is-current'
  const current = noMenu ? 0 : await page.locator(currentSel).count()
  const currentVisible = noMenu ? false : await page.locator(currentSel).first().isVisible()
  let clickLeftAdmin: boolean | null = null
  if (base.startsWith('/admin') && SECTION_ROUTES.some((r) => r.split('?')[0] === base)) {
    await layout.crumb(0).click({ timeout: 8000 })
    await page.waitForURL((u) => !u.hash.includes('/admin'), { timeout: 5000 }).catch(() => {})
    clickLeftAdmin = !page.url().includes('/admin')
  }
  return {
    crumbs: {
      route, dashboard: base === '/dashboard', visible, count,
      firstText, firstHref: hrefs[0] ?? null, midHrefs: hrefs.slice(1, -1),
      lastText, lastHref: last ? hrefs[count - 1] ?? null : null, lastAria, title, clickLeftAdmin,
    },
    menu: noMenu ? null : {
      route,
      links: hrefs.flatMap((href, i) =>
        href === null ? [] : [{ i, path: href.replace(/^#/, '').split('?')[0]! }]),
      current, currentVisible,
    },
  }
}

// --- [G19]: рабочие списки — сначала внимание (openspec: lists-attention-first, Т12) ---
// Заказчик 23.12: «то, что закрыто, то, что не требует от меня внимания, оно должно быть
// спрятано»; «дефолтное состояние на клиенте определяет тот запрос, который пошлётся».

/** строки рабочего списка: тело видимой таблицы (строка «пусто» — не строка) */
const LIST_ROWS = 'main .p-datatable:visible tbody tr:not(.p-datatable-empty-message)'

/** ключи строк — плоский текст: строки одного списка различаются текстом */
const rowKeys = (rows: Locator) => rows.evaluateAll((els) =>
  els.map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()))

/** число на плашке («Требует действия · 12») или null — плашки без числа */
async function chipNumber(chip: Locator): Promise<number | null> {
  const m = (await chip.innerText()).match(/·\s*(\d+)\s*$/)
  return m ? Number(m[1]) : null
}

type ListBody = { total?: number; items: { status?: string }[] }

/** контроль «закрытые строки» — выбором: у списка нет плашек закрытых */
type PickControl = { testid: string; openLabel: string; closedLabel: string }

/** Статусный фильтр рабочего списка (Т12; правка заказчика 23.12: состояние держит
 *  сам фильтр статусов — отдельных плашек «Открытые / Закрытые / Все» нет): при
 *  открытии выбраны ровно открытые статусы; закрытые строки показываются выбором
 *  остальных статусов — всеми вариантами поля (field — css-селектор множественного
 *  поля), всеми ненажатыми плашками ряда (chips — префикс testid) или одной плашкой
 *  «Все» (chip — testid) */
type StatusFilter = { open: string[]; field?: string; chips?: string; chip?: string }

/** Рабочий список правила — строка таблицы гона: адрес, пользователь, контроль
 *  открытого состояния и контроль, показывающий закрытые строки (у списков из одной
 *  плашки — та же плашка: снятие). api — хвост пути GET списка: выбранные статусы
 *  сверяются с запросом, строки на экране — со страницей ответа. */
type WorkList = {
  name: string
  route: string | ((world: G19World) => string)
  user?: (typeof USERS)[keyof typeof USERS]
  status?: StatusFilter
  open?: string
  closed?: string
  pick?: PickControl
  api?: string
  rows?: string
  /** закрытые строки раздел не отдаёт (проверка с закрытой строкой — в спеке потока:
   *  гон сверяет, что она на месте, по строкам-маркерам) */
  elsewhere?: [file: string, markers: string[]]
  /** должно быть в каждой строке — иначе в списке закрытая */
  everyRowHas?: string
}

type G19World = { selfReviewsCycleId: number; queueSessionId: number; cycleIds: number[];
  cleanupEmployees: number[] }

/** сессия «На утверждении» — закрытая строка «Анкет ассесментов» (список отдаёт только
 *  активные анкеты: в работе и на утверждении). В мире сида таких нет: свой запуск
 *  сотруднику без открытой сессии, стороны закрыты принудительно (рецепт session-review).
 *  Запуск — с причиной: в полном прогоне соседние спеки уже запускали этому сотруднику
 *  сессию, без причины минимальный период (90 дн) отвечает 422 */
async function approvalSession(request: APIRequestContext, auth: { Authorization: string },
                               employee: number): Promise<void> {
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: employee, goal: 'regular',
      reason: 'e2e [G19]: сессия «на утверждении» — закрытая строка анкет ассесментов' } })
  expect(launched.status(), `запуск сессии «на утверждении»: ${await launched.text()}`).toBe(201)
  const sessionId = ((await launched.json()) as { id: number }).id
  const kinds = new Map<string, Set<number>>()
  for (const a of (await allAssignments(request, auth)).filter((x) => x.session_id === sessionId)) {
    const kind = a.kind === 'competency-self' ? 'self' : 'manager'
    for (const m of a.progress?.matrices ?? [])
      kinds.set(kind, (kinds.get(kind) ?? new Set()).add(m.matrix_id))
  }
  for (const [kind, matrixIds] of kinds) for (const matrix_id of matrixIds) {
    const closed = await request.post('/api/v1/admin/competency-reassessment/force-close', {
      headers: auth, data: { employee_id: employee, matrix_id, assessor_kind: kind,
        reason: 'Истёк срок разметки' } })
    const text = await closed.text()
    // сторона, уже закрытая соседними спеками полного прогона: разметка по схеме полная,
    // сервер отвечает 409 — сторона закрыта и без гона
    const alreadyComplete = closed.status() === 409 && text.includes('уже полная')
    expect(closed.status() === 200 || alreadyComplete, `force-close ${kind} ${matrix_id}: ${text}`).toBe(true)
  }
}

/** мир гона: цикл, где анкеты приняты и разосланы (закрытые строки реестра), идущая
 *  сессия калибровки сида (очередь пунктов); закрытых строк нет в мире сида у четырёх
 *  списков — заводит гон: запуск цикла → отменён (запуск завершён), сессия калибровки →
 *  отменена, сессия «на утверждении», одно уведомление администратора прочитано
 *  (обратного хода нет — shortcut: след гона в эфемерном стеке). Остальное убирается
 *  за собой: циклы отменяются, своя сессия сотрудника удаляется с заданиями */
async function g19World(request: APIRequestContext): Promise<G19World> {
  const auth = await adminAuth(request)
  const cycles = await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json() as
    { id: number; stage: string }[]
  const closed = cycles.find((c) => c.stage === 'closed')!
  expect(closed, 'цикл стадии closed в мире сида').toBeTruthy()
  const calibration = cycles.find((c) => c.stage === 'calibration')!
  expect(calibration, 'цикл стадии calibration в мире сида').toBeTruthy()
  const sessions = await (await request.get('/api/v1/calibration/sessions',
    { headers: auth, params: { page_size: 200 } })).json() as
    { items: { kind: string; id: number; cycle_id: number; status: string }[] }
  const queueSession = sessions.items.find((s) => s.kind === 'session'
    && s.cycle_id === calibration.id && s.status === 'in_progress')!
  expect(queueSession, 'идущая сессия калибровки в цикле сида').toBeTruthy()
  // сотрудник без сессий в мире сида — своя сессия «на утверждении» ничего не вытесняет
  const employee = await employeeId(request, USERS.lineManager.email)
  // заведённое убирается и при падении заводчика: иначе след гона (сессия «на утверждении»)
  // ломает идущие следом спеки — zz-assessor-exception не снимает последнего ответственного
  const cycleIds: number[] = []
  const created: number[] = []
  try {
    await approvalSession(request, auth, employee)
    const cancelled = await launchCycleLaunch(request, auth)
    created.push(cancelled.cycleId)
    await cancelCycles(request, [cancelled.cycleId])
    const launch = await launchCycleLaunch(request, auth)
    created.push(launch.cycleId)
    cycleIds.push(launch.cycleId)
    const session = await createCalibrationSession(request, auth, launch.cycleId)
    const cancelledSession = await request.post(`/api/v1/calibration/sessions/${session}/cancel`,
      { headers: auth, data: { reason: 'Сессия не нужна', comment: 'e2e [G19]: закрытая строка калибровок' } })
    expect(cancelledSession.status(), `отмена своей сессии #${session}: ${await cancelledSession.text()}`)
      .toBeLessThan(300)
  } catch (error) {
    // уборка — из лучших сил (каждый цикл сам по себе: уже отменённый ответит отказом):
    // наверх идёт исходная ошибка, а не её
    await Promise.allSettled([
      ...created.map((id) => request.post(`/api/v1/reviews/cycles/${id}/cancel`,
        { headers: auth, data: { reason: 'Цикл создан по ошибке' } })),
      resetFreshSessions(request, auth, employee)])
    throw error
  }
  const inbox = await (await request.get('/api/v1/notifications/mine', { headers: auth })).json() as
    { items: { id: number }[] }
  if (inbox.items[0]) {
    const read = await request.post(`/api/v1/notifications/${inbox.items[0].id}/read`, { headers: auth })
    expect(read.status(), 'прочтение уведомления').toBeLessThan(300)
  }
  return { selfReviewsCycleId: closed.id, queueSessionId: queueSession.id, cycleIds,
    cleanupEmployees: [employee] }
}

const WORK_LISTS: WorkList[] = [
  { name: 'Реестр заданий', route: '/admin/assignments', api: '/admin/assignments',
    status: { open: ['pending', 'notified'], field: '[data-testid="filter-status"]:visible' } },
  { name: 'Хаб «Оценки»', route: '/assessments', user: USERS.employee, open: 'hub-state-action',
    closed: 'hub-state-done' },
  { name: 'Запуски', route: '/admin/reassessment', api: '/admin/competency-reassessment/launches',
    status: { open: ['draft', 'active'], field: '[data-testid="launch-status-filter"]' } },
  { name: 'Запуски циклов', route: '/admin/cycle-launch', api: '/admin/cycle-launch/drafts',
    status: { open: ['draft', 'active'], field: '[data-testid="cycle-launch-status-filter"]' } },
  { name: 'Ассесмент-сессии', route: '/admin/assessment-sessions', api: '/admin/competency-sessions',
    status: { open: ['open', 'pending_approval'], field: '[data-testid="filter-status"]:visible' } },
  { name: 'Калибровки', route: '/calibration', api: '/calibration/sessions',
    status: { open: ['draft', 'scheduled', 'in_progress', 'finalizing'], chips: 'calibration-status-chip-' } },
  // очередь — пункт за пунктом до финала (calibration-flow): зафиксированный скрыт
  // по умолчанию, снятие плашки показывает его
  { name: 'Очередь калибровки', route: (w) => `/calibration/${w.queueSessionId}`,
    open: 'calibration-queue-chip-unfixed', rows: 'ul[data-testid="calibration-queue"] > li',
    elsewhere: ['calibration-flow.spec.ts', ['sessionPage.showFixed()',
      'await expect(sessionPage.queueRow(chosenName)).toHaveCount(1)']] },
  { name: 'Анкеты цикла', route: (w) => `/self-reviews?cycle_id=${w.selfReviewsCycleId}`,
    api: '/reviews/self-reviews',
    status: { open: ['submitted', 'edit-requested'], chip: 'self-reviews-status-all' } },
  // список отдаёт только активные анкеты: кроме «в работе» есть лишь «На утверждении» —
  // её и показывает выбор (в мире сида такая сессия заведена гоном)
  { name: 'Анкеты ассесментов', route: '/questionnaires',
    pick: { testid: 'anketa-state', openLabel: 'Требует действий', closedLabel: 'На утверждении' } },
  { name: 'Номинации', route: '/nominations', open: 'nomination-fchip-submitted',
    closed: 'nomination-fchip-approved' },
  { name: 'Пакеты импорта', route: '/imports', api: '/imports',
    status: { open: ['draft', 'failed', 'expired'], field: '[data-testid="imports-status-filter"]' } },
  // одна плашка: снятие показывает и прочитанные
  { name: 'Уведомления', route: '/notifications', open: 'unread-unread', closed: 'unread-unread',
    api: '/notifications/mine' },
  // раздел отдаёт только ждущие решения: закрытых строк в таблице не бывает — действие
  // есть у каждой строки; применённое уходит из очереди (external-hr-events)
  { name: 'Решения по событиям', route: '/admin/hr-decisions', everyRowHas: '[data-testid^="hr-decision-apply-"]',
    elsewhere: ['external-hr-events.spec.ts', ['incoming.applyDecision(decision.id)', 'incoming.expectPending(0)']] },
]

/** выбранные статусы из запроса списка — сортированный список (пустой — все) */
const requestedStatuses = (res: Response): string[] =>
  (new URL(res.url()).searchParams.get('status') ?? '').split(',').filter(Boolean).sort()

/** один список: при открытии выбраны ровно открытые статусы (нажат контроль открытого
 *  состояния, его число — число строк), закрытая строка спрятана и показывается
 *  выбором своего статуса / своим контролем. Возвращает нарушения. */
async function checkWorkList(page: Page, list: WorkList, world: G19World): Promise<string[]> {
  const route = typeof list.route === 'string' ? list.route : list.route(world)
  const at = (what: string) => `${list.name} (${route}): ${what}`
  const out: string[] = []
  const listResponse = () => page.waitForResponse((r) => r.request().method() === 'GET'
    && new URL(r.url()).pathname.endsWith(list.api!), { timeout: 15_000 })
  const settle = async () => {
    await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  const first = list.api ? listResponse() : null
  await open(page, route)
  const rows = page.locator(list.rows ?? LIST_ROWS)
  const before = await rowKeys(rows)
  // последний запрос списка: поле статусов возвращает его само, плашки — по клику
  let last: Promise<Response | null> | null = null

  if (list.status) {
    const firstRes = (await first)!
    const want = [...list.status.open].sort()
    const got = requestedStatuses(firstRes)
    if (got.join() !== want.join())
      out.push(at(`при открытии выбраны не открытые статусы: в запросе «${got.join(', ') || 'нет status» — все'}», ожидалось «${want.join(', ')}»`))
    const body = await firstRes.json() as ListBody
    if ((body.items ?? []).length !== before.length)
      out.push(at(`строк на экране ${before.length} ≠ строк в ответе ${(body.items ?? []).length}`))
    const closedRows = (body.items ?? []).filter((x) => !want.includes(x.status ?? ''))
    if (closedRows.length)
      out.push(at(`в открытом списке ${closedRows.length} строк закрытого статуса (например «${closedRows[0]!.status}»)`))
  } else {
    if (list.pick) {
      const label = (await page.getByTestId(list.pick.testid).innerText()).replace(/\s+/g, ' ').trim()
      if (!label.startsWith(list.pick.openLabel)) out.push(at(`открыт на «${label}», а не на «${list.pick.openLabel}»`))
    } else if (list.open) {
      const chip = page.getByTestId(list.open)
      if (await chip.count() === 0) out.push(at(`нет контроля открытого состояния «${list.open}»`))
      else {
        if (await chip.getAttribute('aria-pressed') !== 'true')
          out.push(at(`контроль «${list.open}» не нажат — закрытые строки не спрятаны`))
        const n = await chipNumber(chip)
        if (n !== null && !first && n !== before.length)
          out.push(at(`число на плашке ${n} ≠ строк на экране ${before.length}`))
      }
    }
    if (first) {
      const body = await (await first).json() as ListBody
      if ((body.items ?? []).length !== before.length)
        out.push(at(`строк на экране ${before.length} ≠ строк в ответе ${(body.items ?? []).length}`))
      const n = list.open ? await chipNumber(page.getByTestId(list.open)) : null
      if (n !== null && body.total !== undefined && n !== body.total)
        out.push(at(`число на плашке ${n} ≠ числу строк ответа ${body.total}`))
    }
  }
  if (list.everyRowHas) {
    const withAction = await rows.filter({ has: page.locator(list.everyRowHas) }).count()
    if (withAction !== before.length)
      out.push(at(`строк без действия (закрытых) в очереди: ${before.length - withAction}`))
  }
  if (list.elsewhere) {
    const source = readFileSync(fileURLToPath(new URL(list.elsewhere[0], import.meta.url)), 'utf8')
    out.push(...list.elsewhere[1].filter((m) => !source.includes(m))
      .map((m) => at(`нет проверки с закрытой строкой — в ${list.elsewhere![0]} нет «${m}»`)))
    return out
  }

  // закрытая строка: спрятана при открытии, показывается выбором своего статуса
  // (Т12: поле — все варианты, ряд плашек — все ненажатые, «Все» — одна плашка) или
  // своим контролом; закрытые за первой страницей (страница короче списка; D9: у
  // уведомлений прочитанные в конце) — с последней страницы видимой таблицы (прежние
  // разделы остаются смонтированными)
  if (list.status?.field) {
    last = setStatuses(page, page.locator(list.status.field), 'all', list.api!)
  } else if (list.status?.chips) {
    const ids = await page.locator(`[data-testid^="${list.status.chips}"][aria-pressed="false"]`)
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!))
    for (const id of ids) { last = listResponse(); await page.getByTestId(id).click() }
  } else if (list.status?.chip) {
    last = listResponse()
    await page.getByTestId(list.status.chip).click()
  } else if (list.pick) {
    await page.getByTestId(list.pick.testid).click()
    await page.getByRole('option', { name: list.pick.closedLabel, exact: true }).click()
  } else {
    // хаб и номинации фильтруют у себя — своего GET списка нет, ответа не ждать
    last = list.api ? listResponse() : null
    await page.getByTestId(list.closed!).click()
  }
  if (last) {
    const res = await last
    // ответа не было — состав в поле уже был «все варианты»: закрытых строк в мире нет
    if (res) {
      const body = await res.json() as { total?: number; items?: unknown[] }
      if ((body.total ?? 0) > (body.items ?? []).length) {
        const tail = listResponse()
        await page.locator('main .app-table:visible .p-paginator-last').click()
        await tail
      }
    }
  } else await page.waitForTimeout(600)
  await settle()
  const after = await rowKeys(rows)
  if (!after.some((k) => !before.includes(k)))
    out.push(at(`не проверен: в мире нет закрытой строки (строк было ${before.length}, стало ${after.length})`))
  return out
}

test.describe('гон правил интерфейса (ui-rules-guard)', () => {
  // сцена-обход кормит по-маршрутные гоны — один воркер и строгий порядок: serial
  test.describe.configure({ mode: 'serial' })
  // обходы по десяткам маршрутов и реестр окон длиннее дефолтных 60 с теста
  test.setTimeout(600_000)
  test.beforeAll(() => { mkdirSync(SHOT_DIR, { recursive: true }) })

  test('обход маршрутов — сцена для по-маршрутных гонов', async ({ page, request }) => {
    await login(page, USERS.admin)
    let deep: Awaited<ReturnType<typeof collectDeepRoutes>> | null = null
    try {
      deep = await collectDeepRoutes(page, request)
      for (const route of [...SECTION_ROUTES, ...deep.routes]) {
        await open(page, route)
        // [G01]: таблиц раздела — не больше одной
        const count = await tables(page).count()
        tour.tables.seen += count
        if (count > 1) tour.tables.many.push(`${route}: ${count}`)
        tour.actions.seen += count
        tour.export.seen += count
        // [G13]: блок фильтров таблицы
        for (const table of await tables(page).all()) {
          const state = await table.getAttribute('data-filters')
          if (state === 'none') tour.filters.bare.push(`${route}: ${await table.getAttribute('data-testid')}`)
          else if (state === 'exempt') {
            const reason = (await table.getAttribute('data-filters-exempt')) ?? ''
            tour.filters.exempt.set(reason, (tour.filters.exempt.get(reason) ?? new Set()).add(route))
          }
        }
        // [G02]: тексты в колонке «Действия»
        for (const offence of await actionTexts(page)) tour.actions.texts.push({ route, ...offence })
        // [G03]: «Скачать таблицу»
        for (const miss of await missingExport(page)) tour.export.missing.push({ route, ...miss })
        // [G09]: отступы текста в рамках/подложке
        tour.padding.push(...await paddingOffences(page, route))
        // [G19]: объявление внимания у каждой таблицы (атрибуты — на каркасе AppTable);
        // отдельных плашек состояния нет — рабочий список открывается выбором в фильтре статусов
        for (const found of await attentionProbe(page)) {
          tour.attention.seen += 1
          if (found.attention === null || found.attention === 'none')
            tour.attention.undeclared.push(`${route}: ${found.table || 'таблица без testid'}`)
          if (found.stateChip)
            tour.attention.stateChips.push(`${route}: ${found.table} — плашка состояния «${found.stateChip}»`)
          if (found.attention === 'exempt' && found.exempt)
            tour.attention.exempt.set(found.exempt, (tour.attention.exempt.get(found.exempt) ?? new Set()).add(route))
        }
        // [G18]: графики в границах блока; радары (ECharts, canvas) и схема переходов
        // (шаблон по данным) рисуются после данных — под нагрузкой не успевали к чтению, и
        // маршрут считался без графика (22.12, четыре стека): дождаться самого графика.
        // Не `main svg`: закрывается инлайн-иконкой PrimeVue мгновенно
        const chart = CHART_WAIT.find(([re]) => re.test(route))
        if (chart) await page.locator(chart[1]).first().waitFor({ timeout: 15_000 }).catch(() => {})
        const found = await page.evaluate(() => {
          const main = document.querySelector('main')
          if (!main) return { seen: 0, offences: [] as string[] }
          const visible = (el: Element) => {
            try { return (el as HTMLElement).checkVisibility?.() ?? (el as HTMLElement).offsetParent !== null } catch { return false }
          }
          const out: string[] = []
          let count = 0
          for (const el of Array.from(main.querySelectorAll<Element>('svg, canvas'))) {
            if (!visible(el) || el.closest('[data-ui-exempt~="G18"]')) continue
            const r = el.getBoundingClientRect()
            if (r.width < 120 || r.height < 30) continue
            count++
            let block: Element | null = el.parentElement
            while (block && block !== document.body) {
              const s = getComputedStyle(block)
              const framed = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth]
                .some((v) => parseFloat(v) > 0)
                || (s.backgroundColor !== 'transparent' && !/,\s*0\)$/.test(s.backgroundColor))
              if (framed) break
              block = block.parentElement
            }
            if (!block) continue
            const b = block.getBoundingClientRect()
            const over = Math.max(b.left - r.left, r.right - b.right)
            if (over > 1) out.push(`${location.hash}: график выходит за границы блока на ${over.toFixed(0)} px`)
          }
          return { seen: count, offences: out }
        })
        tour.charts.seen += found.seen
        if (found.seen) tour.charts.routes.push(`${route} (${found.seen})`)
        tour.charts.offences.push(...found.offences)
        // [G06]/[G14]: пробы крошек и меню
        const probe = await probeCrumbsAndMenu(page, route)
        tour.crumbs.push(probe.crumbs)
        if (probe.menu) tour.menu.push(probe.menu)
      }
      // сцена ассертит только здравый смысл обхода, не правила: таблицы на маршрутах есть
      expect(tour.tables.seen, 'гон обошёл таблицы').toBeGreaterThan(20)
    } finally {
      if (deep) {
        await cleanupDeep(request, deep)
      }
    }
  })

  test('[G01] раздел — одна таблица на каждом маршруте', async () => {
    expect(tour.tables.seen, 'гон обошёл таблицы').toBeGreaterThan(20)
    expect(tour.tables.many, 'раздел — одна таблица (вторая информация — вкладкой или отдельным разделом)')
      .toEqual([])
  })

  test('[G13] таблица без блока фильтров — только с объявленной причиной', async () => {
    expect(tour.filters.bare, 'таблица без фильтров — только с filters-exempt и причиной (02-TABLES: «Колонка = фильтр + сортировка»)')
      .toEqual([])
    // исключения — в отчёт теста: заказчик согласует список причин
    test.info().annotations.push({
      type: 'таблицы без фильтров (объявленные исключения)',
      description: [...tour.filters.exempt].map(([reason, routes]) => `${reason} — ${routes.size} маршр.`).join('; '),
    })
  })

  test('[G02] в колонке «Действия» на каждом маршруте — значки, не текст', async () => {
    expect(tour.actions.seen, 'гон обошёл таблицы').toBeGreaterThan(20)
    expect(tour.actions.texts, 'в колонке действий — значки, не текст').toEqual([])
  })

  test('[G03] у каждой таблицы на каждом маршруте — «Скачать таблицу»', async () => {
    expect(tour.export.seen, 'гон обошёл таблицы').toBeGreaterThan(20)
    expect(tour.export.missing, 'у каждой таблицы — «Скачать таблицу» (маршрут и таблица в списке)')
      .toEqual([])
  })

  test('[G04] страница пакета: на каждой вкладке одна таблица', async ({ page }) => {
    // маршруты с вкладками: открытая вкладка — одна таблица, остальные не собраны (lazy)
    await login(page, USERS.admin)
    await open(page, '/imports')
    // пакеты сида — применённые, закрытые строки списка (Т12): пустой выбор статусов
    // (параметра в запросе нет) показывает их
    await setStatuses(page, page.getByTestId('imports-status-filter'), [], '/imports')
    // список пакетов всегда непустой (пакеты собирает демо-сид); вкладки журналов —
    // у применённого пакета, на ступени «Результат»
    const link = page.locator('[data-testid="imports-table"] tbody tr')
      .filter({ hasText: 'Применён' }).first()
      .locator('[data-testid^="import-open-"]')
    await link.waitFor({ timeout: 15000 })
    await link.click({ timeout: 8000 })
    await expect(page).toHaveURL(new RegExp('/imports/[^/?#]+/\\d+$'))
    // «что сделано» — блоком над вкладками; журнал и аудит — вкладками (ленивые:
    // открытая вкладка — одна таблица, соседняя не собрана)
    const tracking = page.getByTestId('import-tracking')
    const tabs: [string, Locator][] = [['Журнал переходов', page.getByTestId('batch-journal')],
                                       ['Аудит', page.getByTestId('batch-audit')]]
    for (const [title, target] of tabs) {
      await tracking.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) }).click({ timeout: 8000 })
      await expect(target).toBeVisible()
      expect(await tables(page).count(), `вкладка «${title}»: таблиц на странице`).toBeLessThanOrEqual(1)
      expect(await actionTexts(page), `вкладка «${title}»`).toEqual([])
    }
  })

  test('[G05] кнопка «наверх»: прокрученная страница возвращается к началу', async ({ page }) => {
    await login(page, USERS.admin)
    // страница заведомо длиннее порога (400 px): реестр заданий с несколькими десятками строк
    await open(page, '/admin/assignments')
    const top = page.getByTestId('scroll-top')
    await expect(top).toHaveCount(0) // в начале страницы кнопки нет
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    expect(await page.evaluate(() => window.scrollY), 'страница прокручивается').toBeGreaterThan(400)
    await expect(top).toBeVisible()
    await top.click({ timeout: 8000 })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(4)
    await expect(top).toHaveCount(0)
  })

  test('[G06] хлебные крошки на всех маршрутах: первая и последняя — «Perf Review» и страница, последняя — не ссылка с aria-current', async () => {
    for (const probe of tour.crumbs) {
      const base = probe.route.split('?')[0]!
      if (probe.dashboard) {
        // стартовая страница пользователя тропы не имеет
        expect(probe.count, probe.route).toBe(0)
        continue
      }
      expect(probe.visible, probe.route).toBe(true)
      expect(probe.count, `${probe.route}: крошек`).toBeGreaterThanOrEqual(2)
      expect(probe.firstText, probe.route).toBe('Perf Review')
      expect(probe.firstHref, probe.route).not.toBeNull()
      for (let i = 1; i < probe.count - 1; i++) {
        // история сессии (/sessions/<id>): родитель «Ассесмент-сессии» — подпись без ссылки
        // (design D4 change session-history: держатель права матрицы без права реестра
        // по ссылке ушёл бы в отказ); возврат — ссылкой «все сессии →» в шапке страницы
        if (i === 1 && /^\/sessions\/\d+$/.test(base)) continue
        expect(probe.midHrefs[i - 1], `${probe.route}: крошка ${i}`).not.toBeNull()
      }
      const isSection = SECTION_ROUTES.some((r) => r.split('?')[0] === base)
      if (isSection && !DIRECTION_ROUTES.has(base)) {
        // название страницы — одно с document.title (каркас ставит оба из таблиц разделов)
        expect(probe.lastText, probe.route).toBe(probe.title)
      } else {
        // страница сущности/мастера: подпись живая (pageLabel), не пусто
        expect(probe.lastText, `${probe.route}: подпись страницы`).not.toBe('')
      }
      expect(probe.lastHref, `${probe.route}: последняя — не ссылка`).toBeNull()
      expect(probe.lastAria, `${probe.route}: последняя — aria-current="page"`).toBe('page')
      // клик по первой крошке уводит из админки — на стартовую страницу (факт из пробы сцены)
      if (base.startsWith('/admin') && isSection) expect(probe.clickLeftAdmin, probe.route).toBe(true)
    }
  })

  test('[G07] гон «список → сущность»: действие первой строки ведёт на адрес глубже списка; на странице списка нет панели сущности', async ({ page, request }) => {
    await login(page, USERS.admin)
    const layout = new LayoutPage(page)
    let openedDraft = 0
    let launch: { id: number; cycleId: number } | null = null
    const importDrafts: number[] = []
    try {
      const auth = await adminAuth(request)
      // мир начинается с пустым разделом «Запуски циклов» — свой запуск для строки «Открыть»
      launch = await launchCycleLaunch(request, auth)
      // и своя калибровочная сессия в его цикле (сид калибровок не создаёт)
      await createCalibrationSession(request, auth, launch.cycleId)
      // черновики обоих направлений: у сида пакеты применены, вкладка «Черновики» пуста
      importDrafts.push(await createDraft(request, auth, 'staff', 'staff-qg-ok.xlsx'))
      importDrafts.push(await createDraft(request, auth, 'traffic', 'traffic-qg-ok-2020-01.xlsx'))
      for (const { list, action, deeper, section, crumb = 1 } of LISTS) {
        await open(page, list)
        // панель сущности, вставленная в список над таблицей, не применяется: у сущности
        // отдельный адрес («в таблице, которая внизу, отъедет в ебеня» — заказчик 20.12)
        expect(await page.locator('[data-testid^="import-panel-"]').count(), list).toBe(0)
        const first = page.locator(action).first()
        await first.waitFor({ timeout: 15000 })
        await first.click({ timeout: 8000 })
        // навигация в SPA асинхронна — ждём адрес, а не читаем сразу после клика
        await expect(page, `${list}: адрес глубже списка`).toHaveURL(deeper)
        // «Продолжить» цикла открывает мастер черновика — удалим его за собой
        const m = page.url().match(/[?&]draft=(\d+)/)
        if (m && page.url().includes('/admin/cycle-launch/new')) openedDraft = Number(m[1])
        // тропа карточки: раздел — ссылка, сущность — не ссылка и не пуста
        const count = await layout.crumbCount()
        expect(count, `${list}: крошек`).toBeGreaterThanOrEqual(3)
        await expect(layout.crumb(crumb), list).toHaveText(section)
        expect(await layout.crumb(count - 1).getAttribute('href'), list).toBeNull()
        expect((await layout.crumb(count - 1).innerText()).trim(), `${list}: подпись не пуста`).not.toBe('')
      }
    } finally {
      if (openedDraft) await deleteCycleDrafts(request, [openedDraft])
      if (importDrafts.length) await deleteImportDrafts(request, importDrafts)
      if (launch) await cancelCycles(request, [launch.cycleId])
    }
  })

  test('[G08] число-сводка — ссылка на отфильтрованный список: фильтр стоит полем в блоке таблицы, переживает обновление, снимается', async ({ page, request }) => {
    await login(page, USERS.admin)
    for (const { list, number, deeper, filter, param } of NUMBER_LINKS) {
      await open(page, list)
      const link = page.locator(number).first()
      await link.waitFor({ timeout: 15000 })
      // адрес строит роутер (hash-режим): строка «/staff/<id>» уводила на дашборд (Н5, L6)
      expect(await link.getAttribute('href'), `${list}: число — ссылка через роутер`).toMatch(/^#/)
      await link.click({ timeout: 8000 })
      await expect(page, `${list}: список с фильтром`).toHaveURL(deeper)
      // значение пришло ссылкой — стоит полем в блоке фильтров таблицы (заказчик 20.12:
      // «Выведи эти фильтры именно туда, в таблицу к фильтрам»); пометок над таблицей нет
      const field = page.getByTestId(filter)
      await expect(field, 'фильтр — поле в блоке фильтров таблицы').toBeVisible()
      const value = (await field.innerText()).trim()
      expect(value, `${list}: в поле — значение из адреса`).not.toBe('')
      await page.reload()
      await expect(page.getByTestId(filter), 'обновление сохраняет фильтр').toContainText(value)
      const control = page.getByTestId(filter)
      await control.hover()
      await control.locator('.p-select-clear-icon').click({ timeout: 8000 })
      await expect(page, 'снятие убирает параметр из адреса').not.toHaveURL(new RegExp(`[?&]${param}=`))
    }
  })

  test('[G09] текст в блоках с рамкой/подложкой — отступ ≥ 12 px на всех маршрутах и ступенях мастеров', async ({ page, request }) => {
    await login(page, USERS.admin)
    // обход маршрутов — из сцены; здесь — ступени мастеров на своих черновиках
    const offences: PaddingOffence[] = [...tour.padding]
    // ступень мастера — двумя замерами: текст в рамках и края панели ступени
    const measureStep = async (what: string) => {
      offences.push(...await paddingOffences(page, what), ...await steppanelOffences(page, what))
    }
    let importDraft = 0
    let cycleDraft = 0
    try {
      // ступени мастера импорта: проверка → настройки → обзор (свой черновик)
      importDraft = await createDraft(request, await adminAuth(request), 'staff', 'staff-qg-ok.xlsx')
      const batchRoute = `/imports/staff/${importDraft}`
      await open(page, batchRoute)
      await measureStep(`${batchRoute} (ступень «Проверка»)`)
      // Ступень мастера открывается, если кнопка перехода есть, видима и доступна.
      // Объявленные исходы (записываются в отчёт теста): «ступени нет» (направление без
      // настроек), «переход закрыт правилом» (у пакета блокирующие ошибки — кнопка
      // disabled), «ступень уже открыта» (черновик помнит пройденное и открыт дальше:
      // кнопка перехода в DOM, но её панель неактивна — проверяется тем, что следующая
      // ступень действительно видима). Клик по доступной кнопке, который не прошёл, и
      // скрытая кнопка при закрытой следующей ступени — падение: тихих пропусков нет.
      const step = async (target: Locator, what: string, reached: Locator): Promise<boolean> => {
        const attached = await target.waitFor({ state: 'attached', timeout: 10000 }).then(() => true).catch(() => false)
        if (await reached.isVisible()) {
          test.info().annotations.push({ type: 'ступень уже открыта', description: what })
          return true
        }
        if (!attached) {
          test.info().annotations.push({ type: 'ступени нет', description: what })
          return false
        }
        if (await target.isDisabled()) {
          test.info().annotations.push({ type: 'переход закрыт правилом', description: what })
          return false
        }
        if (!(await target.isVisible())) {
          throw new Error(`${what}: кнопка перехода скрыта, а следующая ступень не открыта`)
        }
        await target.click({ timeout: 15000 })
        return true
      }
      const confirm = page.getByTestId('import-settings-confirm')
      const apply = page.getByTestId('import-apply')
      const next = page.getByTestId('import-check-next')
      if (await step(next, `${batchRoute} (ступень «Настройки»)`, confirm)) {
        await confirm.waitFor({ timeout: 5000 }).catch(() => {})
        await measureStep(`${batchRoute} (ступень «Настройки»)`)
        if (await step(confirm, `${batchRoute} (ступень «Что изменится»)`, apply)) {
          await apply.waitFor({ timeout: 10000 }).catch(() => {})
          await measureStep(`${batchRoute} (ступень «Что изменится»)`)
        }
      }
      // ступени мастера запуска цикла: состав → проверка
      await open(page, '/admin/cycle-launch/new')
      cycleDraft = Number(page.url().match(/draft=(\d+)/)?.[1] ?? 0)
      const masterRoute = cycleDraft ? `/admin/cycle-launch/new?draft=${cycleDraft}` : null
      if (masterRoute) {
        await open(page, masterRoute)
        await measureStep(`${masterRoute} (ступень «Состав»)`)
        const checkStep = page.getByTestId('cl-step-check')
        if (await step(page.getByTestId('cl-to-check'), `${masterRoute} (ступень «Проверка»)`, checkStep)) {
          await checkStep.waitFor({ timeout: 10000 }).catch(() => {})
          await measureStep(`${masterRoute} (ступень «Проверка»)`)
        }
      }
      expect(offences, 'блоки с текстом — отступ от границы ≥ 12 px (--sp-3)').toEqual([])
    } finally {
      if (importDraft) await deleteImportDrafts(request, [importDraft])
      if (cycleDraft) await deleteCycleDrafts(request, [cycleDraft])
    }
  })

  /** Анкета USERS.employee в цикле сбора ачивок, доведённая до нужного состояния —
   *  окна реестра «Анкеты цикла» открываются только из реального состояния строки:
   *  «отправлено» — окно возврата, «принято» — окна отмены и правки текста.
   *  Идемпотентно (порядок спек общего мира не определён — из любого состояния). */
  async function selfReviewAt(request: APIRequestContext, auth: { Authorization: string },
                              target: 'submitted' | 'accepted'):
    Promise<{ cycleId: number; srId: number }> {
    const cycles = (await (await request.get('/api/v1/reviews/cycles',
      { headers: auth })).json()) as { id: number; name: string }[]
    // сидовый цикл — по имени: «первый на стадии» мог остаться от раннего спека
    const cycle = cycles.find((c) => c.name === 'Тестовый цикл · self-review')
    expect(cycle, 'цикл «Тестовый цикл · self-review» в мире сида').toBeTruthy()
    const empId = await employeeId(request, USERS.employee.email)
    const rowOf = async (): Promise<{ id: number; status: string } | null> => {
      const resp = await request.get('/api/v1/reviews/self-reviews',
        { headers: auth, params: { cycle_id: cycle!.id, employee_id: empId } })
      expect(resp.status(), 'реестр анкет').toBeLessThan(300)
      const body = (await resp.json()) as { items: ({ id: number; employee_id: number;
        status: string } | null)[] }
      return body.items.find((i) => i && i.employee_id === empId) ?? null
    }
    let row = await rowOf()
    if (row && row.status !== 'draft') {
      // из любого состояния — в черновик: «принято» откатывает админ (с причиной, Ф6),
      // «отправлено» — рукль
      if (row.status === 'accepted')
        expect((await request.post(`/api/v1/reviews/self-reviews/${row.id}/reopen`,
          { headers: auth, data: { reason: 'Принято по ошибке', comment: 'e2e [G10]: перевод состояния' } })).status()).toBeLessThan(300)
      if (row.status === 'submitted') {
        const mgr = await userAuth(request, USERS.lineManager)
        expect((await request.post(`/api/v1/reviews/self-reviews/${row.id}/return`,
          { headers: mgr, data: { comment: 'e2e [G10]: перевод состояния' } })).status()).toBeLessThan(300)
      }
      row = await rowOf()
    }
    if (!row || row.status === 'draft') {
      // отправка сотрудником (параллельный актёр, как в спеках потока)
      const empAuth = await userAuth(request, USERS.employee)
      const post = await request.post('/api/v1/reviews/self', { headers: empAuth, data: {
        cycle_id: cycle!.id, submit: true,
        achievements: [{ text: 'E2E [G10]: окно реестра анкет', self_rating: 'A' },
                       { text: 'E2E [G10]: второе достижение для окна правки', self_rating: 'B' }] } })
      expect(post.status(), `отправка селф-ревью: ${await post.text()}`).toBeLessThan(300)
      row = await rowOf()
    }
    expect(row, 'анкета в «отправлено» после отправки').toBeTruthy()
    if (target === 'accepted' && row!.status !== 'accepted')
      expect((await request.post(`/api/v1/reviews/self-reviews/${row!.id}/accept`,
        { headers: auth, data: {} })).status()).toBeLessThan(300)
    return { cycleId: cycle!.id, srId: row!.id }
  }

  test('[G10] окна реестра — целиком в границах экрана при 390×844 и 1280×720', async ({ page, request }) => {
    await login(page, USERS.admin)
    const auth = await adminAuth(request)
    let launch: { id: number; cycleId: number } | null = null
    try {
      // адреса сущностей — из первых строк списков (id не хардкодятся); мир сида не имеет
      // строк в разделе «Запуски циклов» — свой запуск для окна переходов
      launch = await launchCycleLaunch(request, auth)
      const posCard = `/admin/positions/${await firstRowId(page, '/admin/positions', 'position-open-')}`
      const launchCard = `/admin/cycle-launch/${launch.id}`
      const dictSlug = await firstRowId(page, '/admin/dictionaries', 'dict-open-')
      const empId = await employeeId(request, USERS.employee.email)
      // «Расшифровка для руководителей» (окно уровня АМТ) удалена по приказу 21.12 —
      // строка 2: лист был справкой FYI заказчика; окно ставки теперь — наша ставка
      // с маппингом на АМТ (position-dictionaries, вилки раздельно)

    const windows: WinSpec[] = [
      {
        name: 'окно ставки', route: posCard,
        open: (p) => p.getByTestId('band-add').click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('band-dialog'),
      },
      {
        name: 'окно подтверждения удаления должности', route: '/admin/positions',
        open: (p) => p.locator('[data-testid^="position-remove-"]').first().click({ timeout: 8000 }),
        dialog: pdialog,
      },
      {
        name: 'окно переименования должности (вопрос с полем)', route: '/admin/positions',
        open: (p) => p.locator('[data-testid^="position-rename-"]').first().click({ timeout: 8000 }),
        dialog: pdialog,
      },
      {
        name: 'окно кода АМТ (описание должности АМТ)', route: '/admin/amt',
        open: (p) => p.locator('[data-testid^="amt-code-edit-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('amt-code-dialog'),
      },
      {
        name: 'окно создания элемента справочника', route: `/admin/dictionaries/${dictSlug}`,
        open: (p) => p.getByTestId('dict-item-create-btn').click({ timeout: 8000 }),
        dialog: pdialog,
      },
      {
        name: 'окно переходов сущности', route: launchCard,
        open: (p) => p.getByTestId('cycle-launch-transitions-link').click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('entity-transitions-dialog'),
      },
      {
        name: 'окно аннулирования сессии', route: '/admin/assessment-sessions',
        open: (p) => p.locator('[data-testid^="row-annul-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('annul-dialog'),
      },
      {
        name: 'окно продления дедлайна сессии', route: '/admin/assessment-sessions',
        open: (p) => p.locator('[data-testid^="row-extend-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('extend-deadline-dialog'),
      },
      {
        name: 'окно заданий сессии', route: '/admin/assessment-sessions',
        open: (p) => p.locator('[data-testid^="row-tasks-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('session-tasks-dialog'),
      },
      {
        name: 'окно отметок сессии', route: '/admin/assessment-sessions',
        open: (p) => p.locator('[data-testid^="row-marks-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('session-marks-dialog'),
      },
      {
        name: 'окно ответственных сессии', route: '/admin/assessment-sessions',
        open: (p) => p.locator('[data-testid^="row-responsibles-"]').first().click({ timeout: 8000 }),
        dialog: pdialog,
      },
      {
        name: 'окно разбора сессии', route: '/admin/assessment-sessions',
        // разбор — у сессии, закрытой по статусу: по умолчанию она спрятана (Т12),
        // плашка «Требует разбора» снимает выбор статусов и показывает её
        open: async (p) => {
          const chip = p.getByTestId('filter-needs-review')
          if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click()
          await p.locator('[data-testid^="row-review-"]').first().click({ timeout: 8000 })
        },
        dialog: (p) => p.locator('.p-dialog.review-dialog'),
      },
      {
        name: 'окно «Роль и доступ»', route: '/admin/users',
        open: (p) => p.locator('[data-testid^="user-role-"]').first().click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('role-change-dialog'),
      },
      {
        name: 'окно «Пиры» сотрудника', route: '/staff',
        open: (p) => p.locator('[data-testid="staff-act-peers"]').first().click({ timeout: 8000 }),
        dialog: pdialog,
      },
      {
        name: 'окно «Заменить во всех местах»', route: `/staff/${empId}`,
        open: (p) => p.getByTestId('employee-replace').click({ timeout: 8000 }),
        dialog: (p) => p.getByTestId('replace-dialog'),
      },
      {
        name: 'окно руководителя подразделения', route: '/admin/org-structure',
        open: (p) => p.locator('[data-testid^="org-unit-assign-"]').first().click({ timeout: 8000 }),
        dialog: pdialog,
      },
    ]
      // окна реестра «Анкеты цикла» (change self-review-acceptance): одно состояние
      // анкеты на обе вкладки вьюпорта, группы замеров раздельно — возврат из
      // «отправлено», отмена и правка из «принято» (переводит API-актёр)
      const srSubmitted = await selfReviewAt(request, auth, 'submitted')
      const submittedWindows: WinSpec[] = [
        {
          name: 'окно возврата анкеты на доработку',
          route: `/self-reviews?cycle_id=${srSubmitted.cycleId}`,
          open: (p) => p.getByRole('button', { name: 'Вернуть на доработку', exact: true })
            .first().click({ timeout: 8000 }),
          dialog: (p) => p.locator('[data-testid="self-rev-return-dialog"][role="dialog"]'),
        },
      ]
      // группа «отправлено» меряется, пока анкета отправлена; в «принято» её
      // переводит API-актор после замеров группы — иначе окну возврата не из чего открыться
      for (const [w, h] of [[390, 844], [1280, 720]] as const) {
        await page.setViewportSize({ width: w, height: h })
        for (const win of windows) await measureWindow(page, win, w, h)
        for (const win of submittedWindows) await measureWindow(page, win, w, h)
      }
      const srAccepted = await selfReviewAt(request, auth, 'accepted')
      // принятая анкета — закрытая строка реестра (Т12): «Все» показывает её
      // (первый клик включает, дальше — уже нажата)
      const showEveryState = async (p: Page) => { await new SelfReviewsPage(p).showAllStatuses() }
      const acceptedWindows: WinSpec[] = [
        {
          name: 'окно отмены принятия анкеты',
          route: `/self-reviews?cycle_id=${srAccepted.cycleId}`,
          open: async (p) => {
            await showEveryState(p)
            await p.getByRole('button', { name: 'Отменить принятие', exact: true })
              .first().click({ timeout: 8000 })
          },
          dialog: (p) => p.getByTestId('self-rev-reason-dialog'),
        },
        {
          name: 'окно исправления текста анкеты',
          route: `/self-reviews?cycle_id=${srAccepted.cycleId}`,
          open: async (p) => {
            await showEveryState(p)
            await p.getByRole('button', { name: 'Исправить текст', exact: true })
              .first().click({ timeout: 8000 })
          },
          dialog: (p) => p.locator('[data-testid="self-rev-correct-dialog"][role="dialog"]'),
        },
      ]
      // адрес тот же, что у группы «отправлено»: hash-переход документ не
      // перезагружает — реестр остался бы со старыми строками
      await open(page, acceptedWindows[0]!.route)
      await page.reload()
      await page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
      for (const [w, h] of [[390, 844], [1280, 720]] as const) {
        await page.setViewportSize({ width: w, height: h })
        for (const win of acceptedWindows) await measureWindow(page, win, w, h)
      }
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 })
      if (launch) await cancelCycles(request, [launch.cycleId])
    }
  })

  test('[G11] окна мастеров (черновик цикла, пакет импорта) — целиком в границах экрана', async ({ page, request }) => {
    await login(page, USERS.admin)
    const auth = await adminAuth(request)
    const importDraft = await createDraft(request, auth, 'staff', 'staff-qg-ok.xlsx')
    await open(page, '/admin/cycle-launch/new')
    const cycleDraft = Number(page.url().match(/draft=(\d+)/)?.[1] ?? 0)
    const master = `/admin/cycle-launch/new?draft=${cycleDraft}`
    const windows: WinSpec[] = [
      {
        name: 'окно добавления сотрудников в черновик', route: master,
        open: async (p) => {
          await p.getByTestId('cl-add').waitFor({ timeout: 15000 })
          await p.getByTestId('cl-add').click({ timeout: 8000 })
        },
        dialog: (p) => p.getByTestId('add-dialog'),
      },
      {
        name: 'окно исключения сотрудника из состава', route: master,
        open: async (p) => {
          const row = p.locator('[data-testid^="cl-exclude-"]').first()
          await row.waitFor({ timeout: 15000 })
          await row.click({ timeout: 8000 })
        },
        dialog: pdialog,
      },
      {
        name: 'окно подтверждения удаления черновика цикла', route: '/admin/cycle-launch',
        open: async (p) => {
          const del = p.locator('[data-testid^="cycle-launch-delete-"]').first()
          await del.waitFor({ timeout: 15000 })
          await del.click({ timeout: 8000 })
        },
        dialog: pdialog,
      },
      // «окно применения пакета» в гон не включено: это тот же синглтон подтверждения
      // (AppConfirmDialog), чья геометрия покрыта другими подтверждениями реестра;
      // цепочка его открытия (клик «К настройкам» на мастере) нестабильна из-за
      // вечно анимирующихся масок таблиц — см. гон отступов
    ]
    try {
      expect(cycleDraft, 'мастер создал черновик').toBeGreaterThan(0)
      for (const [w, h] of [[390, 844], [1280, 720]] as const) {
        await page.setViewportSize({ width: w, height: h })
        for (const win of windows) await measureWindow(page, win, w, h)
      }
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 })
      await deleteCycleDrafts(request, cycleDraft ? [cycleDraft] : [])
      await deleteImportDrafts(request, [importDraft])
    }
  })

  test('[G10] окна калибровок (объединение бакетов, добавление участников, фиксация финала) — целиком в границах экрана',
    async ({ page, request }) => {
      // сессия «Идёт» приходит джобой (раз в минуту), «Итоги» — её действием:
      // дефолтных 60 секунд на весь тест может не хватить
      test.setTimeout(180_000)
      await login(page, USERS.admin)
      const auth = await adminAuth(request)
      let launch: { id: number; cycleId: number } | null = null
      let calDraft = 0
      try {
        launch = await launchCycleLaunch(request, auth)
        // мастер черновика — свой (удаляется за собой); сессия — из другого черновика
        // того же цикла, временем в прошлом
        const made = await request.post('/api/v1/calibration/drafts',
          { headers: auth, data: { cycle_id: launch.cycleId } })
        expect(made.status(), `черновик калибровки: ${await made.text()}`).toBeLessThan(300)
        calDraft = ((await made.json()) as { id: number }).id
        const sid = await createCalibrationSession(request, auth, launch.cycleId, true)
        let status = ''
        for (let i = 0; i < 30 && status !== 'in_progress'; i++) {
          status = ((await (await request.get(`/api/v1/calibration/sessions/${sid}`, { headers: auth }))
            .json()) as { status: string }).status
          if (status !== 'in_progress') await page.waitForTimeout(3000)
        }
        expect(status, 'джоба открыла сессию с прошедшим временем').toBe('in_progress')
        const ended = await request.post(`/api/v1/calibration/sessions/${sid}/end-discussion`,
          { headers: auth })
        expect(ended.status(), `«Завершить обсуждение»: ${await ended.text()}`).toBeLessThan(300)
        const clickWhenReady = async (p: Page, testid: string) => {
          const target = p.getByTestId(testid)
          await target.waitFor({ timeout: 15000 })
          await target.click({ timeout: 8000 })
        }
        const wizard = `/calibration/drafts/${calDraft}/composition`
        const windows: WinSpec[] = [
          {
            name: 'окно объединения бакетов калибровки', route: wizard,
            open: (p) => clickWhenReady(p, 'draft-merge'),
            dialog: (p) => p.getByTestId('draft-merge-dialog'),
          },
          {
            name: 'окно добавления участников калибровки', route: `${wizard}?tab=participants`,
            open: (p) => clickWhenReady(p, 'draft-add-participants'),
            dialog: (p) => p.getByTestId('draft-add-participants-dialog'),
          },
          {
            // пакет первого сотрудника мастер карточки открывает сам; админ — держатель
            // права фиксации: действие «Зафиксировать финал» на месте (Ф2)
            name: 'окно фиксации финала калибровки', route: `/calibration/${sid}`,
            open: (p) => clickWhenReady(p, 'calibration-fix-open'),
            dialog: (p) => p.getByTestId('calibration-fix-dialog'),
          },
        ]
        for (const [w, h] of [[390, 844], [1280, 720]] as const) {
          await page.setViewportSize({ width: w, height: h })
          for (const win of windows) await measureWindow(page, win, w, h)
        }
      } finally {
        await page.setViewportSize({ width: 1280, height: 720 })
        await deleteCalibrationDrafts(request, calDraft ? [calDraft] : [])
        if (launch) await cancelCycles(request, [launch.cycleId])
      }
    })

  test('[G12] узкий экран: в крошках видны только первая и последняя', async ({ page, request }) => {
    await login(page, USERS.admin)
    const layout = new LayoutPage(page)
    const auth = await adminAuth(request)
    const importDraft = await createDraft(request, auth, 'staff', 'staff-qg-ok.xlsx')
    const posCard = `/admin/positions/${await firstRowId(page, '/admin/positions', 'position-open-')}`
    try {
      await page.setViewportSize({ width: 600, height: 800 })
      // три крошки: «Perf Review › Импорт данных › Черновик #N» (Н4: раздел — пункт меню,
      // пакет — подпись страницы)
      await open(page, `/imports/staff/${importDraft}`)
      const count = await layout.crumbCount()
      expect(count, 'крошек на странице пакета').toBeGreaterThanOrEqual(3)
      await expect(layout.crumb(0), 'первая видна').toBeVisible()
      await expect(layout.crumb(count - 1), 'последняя видна').toBeVisible()
      for (let i = 1; i < count - 1; i++) {
        await expect(layout.crumb(i), `средняя крошка ${i} скрыта`).toBeHidden()
      }
      // три крошки карточки админки — то же правило
      await open(page, posCard)
      const cardCount = await layout.crumbCount()
      expect(cardCount, 'крошек на карточке').toBeGreaterThanOrEqual(3)
      await expect(layout.crumb(0)).toBeVisible()
      await expect(layout.crumb(cardCount - 1)).toBeVisible()
      for (let i = 1; i < cardCount - 1; i++) {
        await expect(layout.crumb(i), `средняя крошка ${i} скрыта`).toBeHidden()
      }
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 })
      await deleteImportDrafts(request, [importDraft])
    }
  })

  test('[G14] крошка — пункт меню (Н6): каждая крошка-ссылка ведёт на адрес пункта единого меню; активный пункт виден и подсвечен', async ({ page }) => {
    await login(page, USERS.admin)
    // login() только кладёт токен в localStorage — приложение открываем явно (иначе
    // страница остаётся about:blank и меню не смонтируется)
    await open(page, '/dashboard')
    const layout = new LayoutPage(page)
    // множество адресов пунктов меню — с живого меню: колонка единственный источник
    // истины, крошка обязана вести в то самое меню, которое видит пользователь.
    // Каркас и меню монтируются асинхронно после логина — ждём пункты. Пункты всех
    // групп, включая свёрнутые, уже в DOM (PanelMenu прячет их стилями; aria-expanded
    // есть только у раскрытой группы) — раскрывать ничего не нужно
    const menu = page.locator('[data-testid="main-menu"]')
    await menu.waitFor()
    const links = menu.locator('.p-panelmenu-item-link')
    await links.first().waitFor({ state: 'attached' })
    expect(await menu.locator('.p-panelmenu-header').count(), 'группы меню отрисованы').toBeGreaterThan(5)
    const menuAddresses = new Set<string>()
    for (const a of await links.all()) {
      const href = await a.getAttribute('href')
      if (href) menuAddresses.add(href.replace(/^#/, '').split('?')[0]!)
    }
    expect(menuAddresses.size, 'меню собрано').toBeGreaterThan(10)
    // тропы собраны сценой (один обход на файл) — сверяем с живым меню этой страницы
    for (const probe of tour.menu) {
      // каждая крошка-ссылка (в тропе это все, кроме последней на странице сущности)
      // ведёт на адрес пункта меню — никаких «диплингов вглубь мимо меню»
      for (const { i, path } of probe.links) {
        expect(menuAddresses.has(path),
           `${probe.route}: крошка ${i} ведёт на «${path}» — не пункт меню`).toBe(true)
      }
      // активный пункт меню существует, виден (группа раскрыта) и подсвечен:
      // крошки и меню — одно дерево (заказчик: «клики по хлебу должны вести в
      // какой-то раздел слева»)
      expect(probe.current, `${probe.route}: активный пункт меню`).toBe(1)
      expect(probe.currentVisible, `${probe.route}: активный пункт меню`).toBe(true)
    }
  })

  /** Ф2 на живом стеке: «без права запрос не уходит и нет тостов 403». Адреса — из
   *  меню самой роли (пункты всех групп, включая свёрнутые), роли — без админ-прав:
   *  тимлид (дашборд открыт, запуски циклов — нет) и сотрудник; «Моё ревью» — диплинк
   *  без пункта меню (Н9), идёт отдельной строкой. 21.12: дашборд руководителя
   *  запрашивал список запусков циклов — 403 и тост ошибки при каждом открытии. */
  test('[G15] право раньше запроса (Ф2): тур по меню роли без админ-прав — ни одного отказа API и ни одного тоста ошибки', async ({ page }) => {
    test.setTimeout(240_000)
    const roles = [
      { name: 'тимлид', user: USERS.lineManager },
      { name: 'сотрудник', user: USERS.employee },
    ]
    const offences: string[] = []
    for (const role of roles) {
      // смена пользователя — с перезагрузкой документа: login() кладёт токен при
      // загрузке, hash-навигация документ не перезагружает
      await page.goto('about:blank')
      await login(page, role.user)
      // тост ошибки записывается в момент появления — с адресом страницы тогда;
      // сам тост живёт секунды и на следующей странице тура уже «чужой»
      await page.addInitScript(() => {
        const log: { hash: string; text: string }[] = []
        ;(window as unknown as { __errorToasts: typeof log }).__errorToasts = log
        const record = (n: Node) => {
          if (n.nodeType !== 1) return
          const el = n as HTMLElement
          const toast = el.classList.contains('p-toast-message-error')
            ? el : el.querySelector('.p-toast-message-error')
          // пустой узел — клон анимации TransitionGroup (p-toast-message-move)
          const text = toast?.textContent?.trim()
          if (toast && text) log.push({ hash: location.hash, text: text.slice(0, 120) })
        }
        new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(record)))
          .observe(document, { childList: true, subtree: true })
      })
      await open(page, '/')
      const menu = page.locator('[data-testid="main-menu"]')
      await menu.waitFor()
      const links = menu.locator('.p-panelmenu-item-link')
      await links.first().waitFor({ state: 'attached' })
      const addresses = new Set<string>(['/my-review'])
      for (const a of await links.all()) {
        const href = await a.getAttribute('href')
        if (href) addresses.add(href.replace(/^#/, ''))
      }
      expect(addresses.size, `меню роли «${role.name}» собрано`).toBeGreaterThan(3)

      const refused: string[] = []
      const onResponse = (r: Response) => {
        if (r.url().includes('/api/v1/') && r.status() >= 400) {
          refused.push(`[${r.status()}] ${r.request().method()} ${new URL(r.url()).pathname}`)
        }
      }
      page.on('response', onResponse)
      for (const route of addresses) {
        refused.length = 0
        await open(page, route)
        offences.push(...refused.map((f) => `${role.name}: ${route} → ${f}`))
      }
      page.off('response', onResponse)
      // тост ошибки — тот же дефект глазами: глобальный канал поднимает каждый
      // отказ API, даже если страницу он не сломал
      const toasts = await page.evaluate(() =>
        (window as unknown as { __errorToasts: { hash: string; text: string }[] }).__errorToasts)
      offences.push(...new Set(toasts.map((t) =>
        `${role.name}: ${t.hash.replace(/^#/, '')} → тост ошибки «${t.text}»`)))
    }
    expect(offences, 'Ф2: запрос без права').toEqual([])
  })

  /** Н11 (заказчик 22.12: «это два исключения, которые не должны быть слева в меню»):
   *  страница с постоянным входом в шапке пункта меню не занимает — вход работает
   *  колокольчиком и счётчиком ошибок, а не левой колонкой. */
  test('[G16] страницы с входом из шапки — не пункты меню (Н11): «Уведомления» и «Журнал ошибок» открыты колокольчиком и счётчиком ошибок, в левом меню их нет', async ({ page }) => {
    await login(page, USERS.admin)
    await open(page, '/dashboard')
    const menu = page.locator('[data-testid="main-menu"]')
    await menu.waitFor()
    const links = menu.locator('.p-panelmenu-item-link')
    await links.first().waitFor({ state: 'attached' })
    const hrefs = await Promise.all((await links.all()).map((a) => a.getAttribute('href')))
    for (const route of ['/notifications', '/errors', '/my-rights']) {
      expect(hrefs.some((h) => (h ?? '').replace(/^#/, '').split('?')[0] === route),
        `«${route}» — пункт левого меню`).toBe(false)
    }
    await page.getByTestId('bell-button').click()
    await expect(page).toHaveURL(/#\/notifications/) // колокольчик → «Уведомления»
    await page.getByTestId('error-log-button').click()
    await expect(page).toHaveURL(/#\/errors/) // счётчик ошибок → «Журнал ошибок»
    // «Мои права» (23.12): пункт меню профиля — клик на аватар открывает меню, отдельной
    // ссылки в шапке нет (заказчик: «сделаем выпадающее меню по клику на профиль…
    // Ты ебанул ссылку в верхнем меню»)
    const topbar = page.locator('header.topbar')
    await topbar.getByTestId('profile-button').click()
    await page.getByRole('menuitem', { name: 'Мои права' }).click()
    await expect(page).toHaveURL(/#\/my-rights/)
    await expect(topbar.getByTestId('my-rights-button')).toHaveCount(0)
    await expect(topbar.getByRole('button', { name: 'Выйти' })).toHaveCount(0)
  })

  /** П6 (заказчик 22.12: «переходя по ним я попадал сразу в нужный раздел, который должен
   *  проверять с нужной ролью… чтобы я не тратил время на перелогины или многооконность»):
   *  диплинк без localStorage входит под пользователем ссылки; смена пользователя —
   *  в том же окне, без ручного перелогина. Формат — docs/ACCEPTANCE-DEEP-LINKS.md. */
  test('[G17] диплинк приёмки (П6): ссылка ?as=&role= входит под нужным пользователем и открывает раздел ссылки; смена пользователя — в том же окне', async ({ page }) => {
    const me = () => page.evaluate(() =>
      JSON.parse(localStorage.getItem('me') ?? 'null') as { email?: string; role?: string } | null)
    await page.goto('/#/login?as=backendov_b_b@itgri.ru&role=employee&redirect=%2Fassessments')
    await expect(page).toHaveURL(/#\/assessments$/, { timeout: 15_000 })
    expect(await me()).toMatchObject({ email: 'backendov_b_b@itgri.ru', role: 'employee' })

    // другая ссылка в том же окне (без перезагрузки — меняется только hash): вход заново
    await page.goto('/#/login?as=admin@itgri.ru&role=admin&redirect=%2Fadmin%2Fusers')
    await expect(page).toHaveURL(/#\/admin\/users$/, { timeout: 15_000 })
    expect(await me()).toMatchObject({ email: 'admin@itgri.ru', role: 'admin' })

    // прямая ссылка на раздел, роль вне реестра — входа нет, открывается раздел
    await page.goto('/#/assessments?as=admin@itgri.ru&role=root')
    await expect(page).toHaveURL(/#\/assessments$/, { timeout: 15_000 })
    expect(await me()).toMatchObject({ email: 'admin@itgri.ru', role: 'admin' })
  })

  /** К16 (заказчик 22.12: «график выползает за рамки блока. То есть нужно тянуть куда-то
   *  влево-вправо, чтобы он опять попал в рамки. Короче, проверить графики, они не должны
   *  выходить за границы этих квадратных блоков»): каждый видимый график (svg или canvas
   *  от 120 px шириной и 30 px высотой — иконки не в счёт) целиком внутри ближайшего блока
   *  с рамкой или подложкой. Панорама с прокруткой внутри блока помечается
   *  data-ui-exempt="G18" с причиной. 22.12: спарклайны эффективности выходили из блока —
   *  инлайн-ширина svg не сжималась (К10 — соседний инвариант в calibration-pack-resize). */
  test('[G18] графики — в границах своего блока на всех маршрутах', async () => {
    test.info().annotations.push({ type: 'графики на маршрутах', description: tour.charts.routes.join(', ') || 'ни на одном' })
    // тур не должен пройти вхолостую: графики видены и в числе, и больше чем на одном
    // маршруте (22.12, после редизайна калибровки: на маршрутах тура три графика —
    // схема переходов, радар сотрудника, пакет калибровки); при падении сообщение
    // называет маршруты с графиками
    expect(tour.charts.seen, `гон видел графики: ${tour.charts.routes.join(', ') || 'ни на одном маршруте'}`).toBeGreaterThanOrEqual(3)
    expect(tour.charts.routes.length, `графики больше чем на одном маршруте: ${tour.charts.routes.join(', ')}`)
      .toBeGreaterThanOrEqual(2)
    expect(tour.charts.offences, 'К16: график в границах своего блока').toEqual([])
  })

  /** Т12 (заказчик 23.12: «то, что закрыто, то, что не требует от меня внимания, оно должно
   *  быть спрятано»; «Примени это правило касательно всего, поставив выставку гварды»):
   *  тур — у каждой таблицы маршрута объявлено внимание (очередь, реестр с признаками
   *  или причина «вне правила»), отдельных плашек состояния нет — заказчик 23.12:
   *  «не выводил бы отдельные три чипсины - это перегружает интерфейс»; затем — каждый
   *  рабочий список правила: при открытии в фильтре статусов выбраны ровно открытые
   *  статусы, закрытая строка спрятана и показывается своим контролом. Список без
   *  закрытой строки в мире — «не проверен», падение; две очереди (фиксация пункта
   *  калибровки, применение решения) закрытую строку проверяют спеками своих потоков. */
  test('[G19] у каждой таблицы объявлено внимание, отдельных плашек состояния нет (тур)', async () => {
    test.info().annotations.push({ type: 'таблиц на маршрутах тура', description: String(tour.attention.seen) })
    // отчёт заказчику «какие таблицы вне правила и почему» — причины по категориям
    const byCategory = new Map<string, string[]>()
    for (const reason of tour.attention.exempt.keys()) {
      const category = reason.split(':')[0]!.trim()
      byCategory.set(category, [...(byCategory.get(category) ?? []), reason])
    }
    test.info().annotations.push({ type: 'вне правила (Т12)',
      description: [...byCategory].map(([category, reasons]) =>
        `${category} — ${reasons.length} таблиц(ы): ${reasons.join('; ')}`).join(' | ') || 'ни одной' })
    expect(tour.attention.seen, 'тур видел таблицы').toBeGreaterThan(20)
    expect(tour.attention.undeclared, 'Т12: у каждой таблицы объявлено внимание (queue | flags) или причина «вне правила»').toEqual([])
    expect(tour.attention.stateChips, 'Т12: состояние списка держит фильтр статусов, отдельных плашек нет').toEqual([])
  })

  /** по каждому списку правила — отдельно от тура: гоняется и один, без обхода маршрутов */
  test('[G19] по каждому рабочему списку: закрытая строка спрятана при открытии и показывается выбором своего статуса', async ({ page, request }) => {
    test.setTimeout(300_000)
    await login(page, USERS.admin)
    const world = await g19World(request)
    const offences: string[] = []
    try {
      let signed = USERS.admin
      for (const list of WORK_LISTS) {
        // смена пользователя — с перезагрузкой документа (как в [G15])
        const who = list.user ?? USERS.admin
        if (who !== signed) {
          await page.goto('about:blank')
          await login(page, who)
          signed = who
        }
        // проверка сломалась действием (ждун, клик) — имя списка не терять
        offences.push(...await checkWorkList(page, list, world)
          .catch((e: Error) => [`${list.name}: проверка сломалась — ${e.message.split('\n')[0]}`]))
      }
    } finally {
      await cancelCycles(request, world.cycleIds)
      const auth = await adminAuth(request)
      for (const employee of world.cleanupEmployees) await resetFreshSessions(request, auth, employee)
    }
    expect(offences, 'Т12: рабочие списки — сначала внимание').toEqual([])
  })
})

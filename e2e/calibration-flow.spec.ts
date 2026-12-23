import { expect, test } from '@playwright/test'
import { adminAuth, login, userAuth, USERS } from './helpers'
import { CalibrationListPage } from './pages/CalibrationListPage'
import { CalibrationDraftPage } from './pages/CalibrationDraftPage'
import { CalibrationSessionPage } from './pages/CalibrationSessionPage'
/** открытые статусы списка калибровок (Т12) — состав первого запроса раздела */
const CALIBRATION_OPEN = ['draft', 'scheduled', 'in_progress', 'finalizing']

/**
 * Полный путь калибровки (change calibration-session-management, tasks 5.1):
 * черновик с предложением состава → правка бакетов (перенос, разделение,
 * участники) → проверка с быстрым действием в находке (К.3) → запуск →
 * автооткрытие по времени (джоба, ≤ 90 сек) → три участника голосуют →
 * вскрытие → флип с причиной → «Итоги» → фиксация лидером и правом →
 * «Завершена» → финалы в решениях.
 *
 * Мир — сид (seed_demo, «Тестовый цикл · calibration»): все активные сотрудники
 * в цикле, зоны backend/android/qa; по backend уже открыта сессия «Калибровка
 * Backend» (действие сида) — её сотрудники попадают в находку
 * already_in_open_session и исключаются быстрым действием на «Проверке» (К.3),
 * опустевший backend-бакет удаляется на «Параметрах». Драма — на android-бакете
 * (тимлид Ковалёв = line-руководитель своих, фиксация лидером детерминирована).
 * Ведущий и админ — через UI; параллельные участники (голоса, флип, фиксация)
 * — через API их учётками, как принято в спеках (session-flow).
 *
 * П1 (масштаб): замер времени списка, проверки и запуска — заметно быстрее
 * секунды; числа для зоны 300+ снимает та же спека на мире staff-scale-620.
 */

type Cycle = { id: number; name: string; stage: string }
type Bucket = { key: string; title: string; zone: string; employee_ids: number[];
                participants: { user_id: number; source: string }[]; host_user_id: number | null }
type DraftCard = { id: number; confirmed_step: string; buckets: Bucket[];
                   check: { blockers: { code: string }[] } }

const CTO = { email: 'cto_v@itgri.ru', role: 'cto' }
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }

/** Метка своих сессий: названия бакетов тест несёт с ней — запущенные сессии
 *  узнаваемы, тест убирает их за собой (незакрытые — отменяет). Без этого
 *  повторный прогон на том же мире ловит своих же сотрудников как занятых. */
const MARK = 'E2E '

async function cancelMarkedSessions(r: import('@playwright/test').APIRequestContext,
                                    auth: { Authorization: string }) {
  const page = (await (await r.get('/api/v1/calibration/sessions',
    { headers: auth, params: { page_size: 200 } })).json()) as
    { items: { kind: string; id: number; title: string; status: string }[] }
  for (const s of page.items) {
    if (s.kind === 'session' && s.title.startsWith(MARK)
        && ['scheduled', 'in_progress', 'finalizing'].includes(s.status)) {
      // отмена — с причиной (Ф6, приказ 22.12): без неё сервер отвечает 422
      const res = await r.post(`/api/v1/calibration/sessions/${s.id}/cancel`,
        { headers: auth, data: { reason: 'Сессия не нужна', comment: 'уборка e2e за собой' } })
      expect(res.status(), `отмена своей сессии #${s.id}: ${await res.text()}`).toBeLessThan(300)
    }
  }
}

/** Цикл стадии calibration (сид: «Тестовый цикл · calibration»). */
async function calibrationCycle(r: import('@playwright/test').APIRequestContext,
                                auth: { Authorization: string }): Promise<Cycle> {
  const resp = await r.get('/api/v1/reviews/cycles', { headers: auth })
  expect(resp.status(), 'список циклов').toBeLessThan(300)
  const cycles = (await resp.json()) as Cycle[]
  const cycle = cycles.find((c) => c.stage === 'calibration')
  expect(cycle, 'цикл стадии calibration в мире сида').toBeTruthy()
  return cycle!
}

async function createDraft(r: import('@playwright/test').APIRequestContext,
                           auth: { Authorization: string }, cycleId: number): Promise<number> {
  const resp = await r.post('/api/v1/calibration/drafts', { headers: auth, data: { cycle_id: cycleId } })
  expect(resp.status(), `черновик: ${await resp.text()}`).toBeLessThan(300)
  return ((await resp.json()) as { id: number }).id
}

async function draftCard(r: import('@playwright/test').APIRequestContext,
                         auth: { Authorization: string }, id: number): Promise<DraftCard> {
  const resp = await r.get(`/api/v1/calibration/drafts/${id}`, { headers: auth })
  expect(resp.status()).toBeLessThan(300)
  return await resp.json()
}

async function userIdByEmail(r: import('@playwright/test').APIRequestContext,
                             auth: { Authorization: string }, email: string): Promise<number> {
  const resp = await r.get('/api/v1/admin/users', { headers: auth })
  expect(resp.status()).toBeLessThan(300)
  const users = (await resp.json()) as { id: number; email: string }[]
  const found = users.find((u) => u.email === email)
  expect(found, `учётка ${email}`).toBeTruthy()
  return found!.id
}

async function employeeName(r: import('@playwright/test').APIRequestContext,
                            auth: { Authorization: string }, employeeId: number): Promise<string> {
  const resp = await r.get(`/api/v1/staff/employees/${employeeId}`, { headers: auth })
  expect(resp.status()).toBeLessThan(300)
  return ((await resp.json()) as { full_name: string }).full_name
}

/** Голос/флип участника через API (параллельный актёр; причина флипа обязательна). */
async function apiVote(r: import('@playwright/test').APIRequestContext,
                       who: { email: string; role: string }, sessionId: number,
                       itemId: number, letter: string, comment: string, revote = false) {
  const headers = await userAuth(r, who)
  const path = revote ? 'revote' : 'vote'
  const resp = await r.post(`/api/v1/calibration/sessions/${sessionId}/${path}`,
    { headers, data: { item_id: itemId, letter, comment } })
  expect(resp.status(), `голос ${who.email}: ${await resp.text()}`).toBeLessThan(300)
}

/** Фиксация финала через API (кто — по праву/руководству, проверяет сервер). */
async function apiFix(r: import('@playwright/test').APIRequestContext,
                      who: { email: string; role: string }, sessionId: number,
                      itemId: number, letter: string, comment: string) {
  const headers = await userAuth(r, who)
  const resp = await r.post(`/api/v1/calibration/sessions/${sessionId}/items/${itemId}/fix`,
    { headers, data: { letter, comment } })
  expect(resp.status(), `фиксация ${who.email}: ${await resp.text()}`).toBeLessThan(300)
}

test.describe('Калибровки: полный путь (tasks 5.1)', () => {
  test.afterEach(async ({ request }) => {
    // за собой: незакрытые сессии теста отменяются — мир сида остаётся как был
    await cancelMarkedSessions(request, await adminAuth(request))
  })

  test('черновик → правки → проверка → запуск → автооткрытие → голоса → итоги → финалы в решениях',
    async ({ page, request }) => {
      // автооткрытие сессии — джоба раз в минуту (ждём до 90 секунд): дефолтных 60
      // секунд на весь тест не хватает, лотерея по фазе тика
      test.setTimeout(240_000)
      const auth = await adminAuth(request)
      // браузер должен быть залогинен: без этого router guard ведёт на /login
      await login(page, USERS.admin)
      const list = new CalibrationListPage(page)
      const wizard = new CalibrationDraftPage(page)
      const sessionPage = new CalibrationSessionPage(page)

      // --- мир: цикл стадии calibration, черновик с предложением по зонам; свои
      //     незакрытые сессии прежнего прогона — отменить, названия бакетов — с меткой ---
      const cycle = await calibrationCycle(request, auth)
      await cancelMarkedSessions(request, auth)
      const draftId = await createDraft(request, auth, cycle.id)
      const stamp = Date.now()
      const proposed = await draftCard(request, auth, draftId)
      const renamed = await request.patch(`/api/v1/calibration/drafts/${draftId}`,
        { headers: auth, data: { buckets: proposed.buckets.map((b) =>
          ({ ...b, title: `${MARK}${b.title} ${stamp}` })) } })
      expect(renamed.status(), `названия бакетов: ${await renamed.text()}`).toBeLessThan(300)
      const card = await draftCard(request, auth, draftId)
      // мир сида: backend уже в открытой сессии «Калибровка Backend» — её бакет
      // уйдёт с «Проверки», драма — на android (тимлид Ковалёв — line-руководитель)
      const backendBucket = card.buckets.find((b) => b.zone === 'backend')
      const mainBucket = card.buckets.find((b) => b.zone === 'android')
      expect(backendBucket, 'зона backend в мире сида').toBeTruthy()
      expect(mainBucket?.employee_ids.length, 'android-команда в цикле').toBeGreaterThan(0)
      const adminUserId = await userIdByEmail(request, auth, USERS.admin.email)
      for (const email of [USERS.lineManager.email, CTO.email, KOVALEV.email]) {
        await userIdByEmail(request, auth, email) // учётки участников — мир сида
      }

      // --- список: одна таблица, черновик виден, «Продолжить» — на подтверждённом этапе ---
      const t0 = Date.now()
      // Т12: раздел открывается на открытых статусах — первый запрос несёт их состав
      const firstList = page.waitForResponse((r) => {
        const url = new URL(r.url())
        return url.pathname.endsWith('/calibration/sessions')
          && url.searchParams.get('status') === CALIBRATION_OPEN.join(',')
      })
      await list.open()
      expect((await firstList).status(), 'первый запрос списка — открытые статусы (Т12)').toBe(200)
      await list.table.waitFor()
      const listRenderMs = Date.now() - t0
      expect(listRenderMs, 'П1: список рендерится заметно быстрее секунды').toBeLessThan(1000)
      await expect(list.statusOf('draft', draftId)).toHaveText('Черновик')
      await page.getByTestId(`calibration-resume-${draftId}`).click()
      await wizard.wizard.waitFor()
      await wizard.expectOpenedAtStep('composition')

      // --- правки состава: перенос между бакетами и разделение массовым «в новый» ---
      if (backendBucket) {
        await wizard.moveEmployee(mainBucket!.employee_ids[0], backendBucket.title)
        await wizard.moveEmployee(mainBucket!.employee_ids[0], mainBucket!.title)
      }
      const qaBucket = card.buckets.find((b) => b.zone === 'qa')
      if (qaBucket && qaBucket.employee_ids.length >= 2) {
        await wizard.splitIntoNewBucket(
          [`${qaBucket.key}:${qaBucket.employee_ids[0]}`, `${qaBucket.key}:${qaBucket.employee_ids[1]}`], /·/)
      }

      // --- участники android-бакета: голосующие и line-руководитель (фиксирует).
      // Предложение уже тащит руководителей зоны (CTO/Ковалёв могут быть там) —
      // добавляем только недостающих: каталог ({user_id, full_name}, без почт)
      // минус состав бакета, поиск в окне по имени, клик по точному testid.
      // Админ — ведущий бакета: в состав сессии попадает сам ---
      const catalog = (await (await request.get('/api/v1/calibration/participants-catalog',
        { headers: auth })).json()) as { user_id: number; full_name: string }[]
      const inBucket = new Set((mainBucket!.participants || []).map((p) => p.user_id))
      for (const email of [USERS.lineManager.email, CTO.email, KOVALEV.email]) {
        const uid = await userIdByEmail(request, auth, email)
        if (inBucket.has(uid)) continue // уже участник предложением — не дублируем
        const name = catalog.find((u) => u.user_id === uid)?.full_name
        expect(name, `${email} в каталоге участников`).toBeTruthy()
        await wizard.addParticipant(mainBucket!.title, name!, uid)
      }

      // --- параметры: ведущий admin (email = full_name у dev-пользователя), дата
      //     на минуту раньше — джоба откроет сессию сама; формат поля — «yy-mm-dd HH:mm» ---
      await wizard.nextParams()
      const fresh = await draftCard(request, auth, draftId)
      const soon = new Date(Date.now() - 60_000)
      const pad = (n: number) => String(n).padStart(2, '0')
      const dateIso = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())} ` +
        `${pad(soon.getHours())}:${pad(soon.getMinutes())}`
      for (const b of fresh.buckets) {
        await wizard.setBucketParams(b.key, { dateIso, host: USERS.admin.email })
      }

      // --- проверка: backend-сотрудники в открытой сессии — «Убрать» в находке (К.3);
      //     опустевший backend-бакет удаляется на «Параметрах»; запуск ---
      await wizard.nextCheck()
      const tCheck = Date.now()
      const withCheck = await draftCard(request, auth, draftId)
      const checkMs = Date.now() - tCheck
      expect(checkMs, 'П1: проверка быстрее секунды').toBeLessThan(1000)
      expect(withCheck.check.blockers.some((b) => b.code === 'already_in_open_session'),
        'мир: backend-сотрудники в находке').toBe(true)
      await wizard.excludeFromFinding('already_in_open_session')
      await wizard.reloadCheck()
      const afterExclude = await draftCard(request, auth, draftId)
      const emptyKeys = afterExclude.buckets.filter((b) => !b.employee_ids.length).map((b) => b.key)
      if (emptyKeys.length) {
        await wizard.removeEmptyBuckets(emptyKeys)
        // правка параметров закрывает «Проверку»: к запуску — снова через неё
        await wizard.nextCheck()
      }

      const tLaunch = Date.now()
      await wizard.launch()
      const launchMs = Date.now() - tLaunch
      expect(launchMs, 'П1: запуск быстрее секунды').toBeLessThan(1000)
      // сессия android-бакета — по названию (title бакета = зона)
      const sessionHref = await wizard.sessionLinkByTitle(mainBucket!.title)
        .getAttribute('href')
      const sessionId = Number(sessionHref!.match(/(\d+)$/)![0])

      // --- автооткрытие джобой в течение 90 секунд (дата на минуту раньше:
      //     к нашему заходу сессия может быть уже открыта — ждём «Идёт») ---
      await sessionPage.open(sessionId)
      await sessionPage.expectStatus('Идёт') // джоба calibration-session-open

      // --- три участника голосуют: admin (ведущий) — UI, Логинов и CTO — API ---
      const items = (await (await request.get(`/api/v1/calibration/sessions/${sessionId}`,
        { headers: auth })).json()) as { items: { item_id: number; employee_id: number }[] }
      const item = items.items[0]
      const chosenName = await employeeName(request, auth, item.employee_id)
      await apiVote(request, USERS.lineManager, sessionId, item.item_id, 'B', 'ровно по матрице')
      await apiVote(request, CTO, sessionId, item.item_id, 'B', 'согласен с руклем')
      await sessionPage.openPack(item)
      await sessionPage.vote('B', 'по пакету согласен')

      // --- вскрытие ведущим и флип с причиной (история сохраняется) ---
      await sessionPage.reveal(item.item_id)
      await apiVote(request, CTO, sessionId, item.item_id, 'C',
        'увидел лучше', true)

      // --- «Итоги»: фиксация лидером (Ковалёв — рукль android) и правом (админ);
      //     последняя фиксация завершает сессию ---
      await sessionPage.endDiscussion()
      await sessionPage.expectStatus('Итоги')
      await apiFix(request, KOVALEV, sessionId, item.item_id, 'C', 'итог обсуждения команды')

      const afterFix = (await (await request.get(`/api/v1/calibration/sessions/${sessionId}`,
        { headers: auth })).json()) as { status: string; items: { item_id: number; employee_id: number;
        status: string; final_letter: string | null }[] }
      const rest = afterFix.items.filter((i) => i.status !== 'fixed')
      expect(rest.length, 'в сессии есть пункты для фиксации правом').toBeGreaterThan(0)
      // правом (админ) — все, кроме последнего: последний — через окно фиксации,
      // он же завершает сессию
      for (const r of rest.slice(0, -1)) {
        await apiFix(request, USERS.admin, sessionId, r.item_id, r.final_letter || 'B',
                     'право фиксации: админ')
      }
      const last = rest.at(-1)!
      await sessionPage.openPack(last)
      await sessionPage.fixFinal(last.final_letter || 'B', '', 'право фиксации: админ')
      await sessionPage.expectStatus('Завершена')

      // --- очередь (Т12, D1-исключение): «Без финала» нажата по умолчанию —
      //     все пункты зафиксированы, очередь пуста с пояснением; снятие плашки
      //     показывает зафиксированные; порядок сессии не перемешан ---
      await expect(sessionPage.queue).toContainText('Незафиксированных пунктов нет')
      await sessionPage.showFixed()
      await expect(sessionPage.queueRow(chosenName)).toHaveCount(1)

      // --- результаты: голоса с именами и сменами, фиксации с именем (4.3) ---
      await sessionPage.openResults()
      await expect(sessionPage.resultRow(chosenName)).toContainText('увидел лучше')

      // --- финалы в решениях ---
      const decisions = (await (await request.get('/api/v1/decisions',
        { params: { cycle_id: String(cycle.id) }, headers: auth })).json()) as
        { items?: { employee_id: number; final_rating: string }[] } |
        { id: number; employee_id: number; final_rating: string }[]
      const rows = Array.isArray(decisions) ? decisions : decisions.items || []
      const own = rows.find((d) => d.employee_id === item.employee_id)
      expect(own, 'финал сотрудника перенесён в решения').toBeTruthy()
      expect(own!.final_rating.startsWith('C'), 'фиксация лидера C — в решении').toBe(true)

      // --- список: плашка статуса — фильтр (Т9): под «Завершена» — только завершённые,
      //     число плашки = число строк; под «Черновик» — только черновики (баг 21.12:
      //     фильтр лишь прятал черновики, под любой плашкой шли все сессии подряд).
      //     Плашки статусов множественные (Т12): при открытии нажаты открытые статусы;
      //     плашка оставляет только свой статус.
      //     Ассерты — под toPass: ответ пришёл раньше перерисовки таблицы ---
      await list.open()
      const closedPage = await list.clickStatusChip('closed')
      await expect(async () => {
        const labels = await list.rowStatusLabels()
        expect(labels.length, 'под плашкой «Завершена» есть строки').toBeGreaterThan(0)
        expect([...new Set(labels)], 'под плашкой — строки только её статуса').toEqual(['Завершена'])
        expect(labels.length, 'число плашки = число строк').toBe(closedPage.total)
      }).toPass({ timeout: 10_000 })
      const listDraft = await createDraft(request, auth, cycle.id)
      await list.clickStatusChip('draft')
      await expect(async () => {
        const labels = await list.rowStatusLabels()
        expect(labels.length, 'под «Черновик» виден свой черновик').toBeGreaterThan(0)
        expect(labels.every((l) => l === 'Черновик'), 'под «Черновик» сессий нет').toBe(true)
      }).toPass({ timeout: 10_000 })
      await expect(list.statusOf('draft', listDraft)).toHaveText('Черновик')
      expect((await request.delete(`/api/v1/calibration/drafts/${listDraft}`, { headers: auth })).status(),
        'уборка своего черновика').toBeLessThan(300)
    })
})

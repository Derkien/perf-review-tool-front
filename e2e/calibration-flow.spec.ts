import { expect, test } from '@playwright/test'
import { adminAuth, userAuth, USERS } from './helpers'
import { CalibrationListPage } from './pages/CalibrationListPage'
import { CalibrationDraftPage } from './pages/CalibrationDraftPage'
import { CalibrationSessionPage } from './pages/CalibrationSessionPage'

/**
 * Полный путь калибровки (change calibration-session-management, tasks 5.1):
 * черновик с предложением состава → правка бакетов (перенос, разделение,
 * участники) → проверка с быстрым действием в находке (К.3) → запуск →
 * автооткрытие по времени (джоба, ≤ 90 сек) → три участника голосуют →
 * вскрытие → флип с причиной → «Итоги» → фиксация лидером и правом →
 * «Завершена» → финалы в решениях.
 *
 * Ведущий и администратор — через UI; параллельные участники (голоса, флип,
 * фиксация лидером) — через API их учётками, как принято в спеках (session-flow:
 * markAll через API). Мир спека готовит сам через API.
 *
 * П1 (масштаб): замер времени списка, проверки и запуска — заметно быстрее
 * секунды. Числа снимаются на любом мире; на стеке с зоной 300 сотрудников
 * (сид 5.2) те же замеры дают числа для отчёта.
 */

type Cycle = { id: number; name: string; stage: string }
type DraftCard = {
  id: number; confirmed_step: string
  buckets: { key: string; title: string; zone: string; employee_ids: number[];
             participant_ids: number[]; host_user_id: number | null }[]
  check: { blockers: { code: string }[] }
}

const EMPLOYEE_BLOCKERS = ['duplicate_bucket_employees', 'not_in_cycle', 'already_in_open_session']

/** Активный цикл для черновика (мир сида). */
async function activeCycle(r: import('@playwright/test').APIRequestContext,
                           auth: { Authorization: string }): Promise<Cycle> {
  const resp = await r.get('/api/v1/reviews/cycles', { headers: auth })
  expect(resp.status(), 'список циклов').toBeLessThan(300)
  const cycles = (await resp.json()) as Cycle[]
  const cycle = cycles.find((c) => !['closed', 'imported'].includes(c.stage))
  expect(cycle, 'активный цикл в мире е2е').toBeTruthy()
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

test.describe('Калибровки: полный путь (tasks 5.1)', () => {
  test('черновик → правки → проверка → запуск → автооткрытие → голоса → итоги → финалы в решениях',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const list = new CalibrationListPage(page)
      const wizard = new CalibrationDraftPage(page)
      const sessionPage = new CalibrationSessionPage(page)

      // --- мир: активный цикл, черновик с предложением состава ---
      const cycle = await activeCycle(request, auth)
      const draftId = await createDraft(request, auth, cycle.id)
      const card = await draftCard(request, auth, draftId)
      const bucket = card.buckets[0]
      expect(bucket.employee_ids.length, 'предложение состава: в бакете есть сотрудники').toBeGreaterThan(0)
      const firstEmployee = bucket.employee_ids[0]
      const firstEmployeeName = await employeeName(request, auth, firstEmployee)
      await userIdByEmail(request, auth, USERS.employee.email)
      await userIdByEmail(request, auth, USERS.lineManager.email)

      // --- список: одна таблица, черновик виден, «Продолжить» — на подтверждённом этапе ---
      const t0 = Date.now()
      await list.open()
      await list.table.waitFor()
      const listRenderMs = Date.now() - t0
      expect(listRenderMs, 'П1: список рендерится заметно быстрее секунды').toBeLessThan(1000)
      await expect(list.statusOf(draftId)).toHaveText('Черновик')
      await page.getByTestId(`calibration-resume-${draftId}`).click()
      await wizard.wizard.waitFor()
      await wizard.expectOpenedAtStep('composition')

      // --- правки состава: перенос (если бакетов несколько) и разделение ---
      if (card.buckets.length > 1) {
        const other = card.buckets[1]
        await wizard.moveEmployee(firstEmployee, other.title)
        // вернуть обратно: дальше сценарий ведёт первый бакет
        await wizard.moveEmployee(firstEmployee, bucket.title)
      }
      if (bucket.employee_ids.length > 1) {
        const second = bucket.employee_ids[1]
        await wizard.splitIntoNewBucket([`${bucket.key}:${second}`], /·/)
      }

      // --- параметры: ведущий и дата (на минуту раньше — джоба откроет сессию) всем бакетам ---
      await wizard.nextParams()
      const fresh = await draftCard(request, auth, draftId)
      const soon = new Date(Date.now() - 60_000)
      const pad = (n: number) => String(n).padStart(2, '0')
      const dateIso = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T` +
        `${pad(soon.getHours())}:${pad(soon.getMinutes())}`
      for (const b of fresh.buckets) {
        await wizard.setBucketParams(b.key, { dateIso, host: 'Админ' })
      }

      // --- участники: три голосующих с учётками (первый бакет) ---
      await wizard.addParticipant(bucket.title, USERS.admin.email)
      await wizard.addParticipant(bucket.title, USERS.lineManager.email)
      await wizard.addParticipant(bucket.title, USERS.employee.email)

      // --- проверка: сотрудник-блокер — быстрым действием в находке (К.3); запуск ---
      await wizard.nextCheck()
      const tCheck = Date.now()
      const withCheck = await draftCard(request, auth, draftId)
      const checkMs = Date.now() - tCheck
      expect(checkMs, 'П1: проверка быстрее секунды').toBeLessThan(1000)
      const employeeBlockers = [...new Set(withCheck.check.blockers.map((b) => b.code))]
        .filter((code) => EMPLOYEE_BLOCKERS.includes(code))
      for (const code of employeeBlockers) {
        await wizard.excludeFromFinding(code)
      }
      if (employeeBlockers.length) {
        // перечитать проверку после правок: назад по тропе — вперёд («Проверка» с check)
        await wizard.reloadCheck()
      }
      const tLaunch = Date.now()
      await wizard.launch()
      const launchMs = Date.now() - tLaunch
      expect(launchMs, 'П1: запуск быстрее секунды').toBeLessThan(1000)
      const sessionHref = await wizard.sessionLinks().first().getAttribute('href')
      const sessionId = Number(sessionHref!.match(/(\d+)$/)![0])

      // --- «Запланирована» → автооткрытие джобой в течение 90 секунд ---
      await sessionPage.open(sessionId)
      await sessionPage.expectStatus('Запланирована')
      await sessionPage.expectStatus('Идёт') // джоба calibration-session-open

      // --- три участника голосуют: двое через API, ведущий (админ) — через UI ---
      const items = (await (await request.get(`/api/v1/calibration/sessions/${sessionId}`,
        { headers: auth })).json()) as { items: { item_id: number; employee_id: number }[] }
      const item = items.items.find((i) => i.employee_id === firstEmployee)!
      await apiVote(request, USERS.lineManager, sessionId, item.item_id, 'B', 'ровно по матрице')
      await apiVote(request, USERS.employee, sessionId, item.item_id, 'B', 'согласен с руклем')
      await sessionPage.openPack(firstEmployee)
      await sessionPage.vote('B', 'по пакету согласен')

      // --- вскрытие ведущим и флип с причиной (история сохраняется) ---
      await sessionPage.reveal()
      await apiVote(request, USERS.employee, sessionId, item.item_id, 'C',
        'после вскрытия вижу распределение — поднимаю', true)

      // --- «Итоги»: фиксация лидером, остальные — правом; последняя завершает ---
      await sessionPage.endDiscussion()
      await sessionPage.expectStatus('Итоги')
      const managerHeaders = await userAuth(request, USERS.lineManager)
      const fix1 = await request.post(`/api/v1/calibration/sessions/${sessionId}/items/${item.item_id}/fix`,
        { headers: managerHeaders, data: { letter: 'C', borderline_flag: null, comment: 'итог обсуждения зоны' } })
      expect(fix1.status(), `фиксация лидером: ${await fix1.text()}`).toBeLessThan(300)

      const afterFix = (await (await request.get(`/api/v1/calibration/sessions/${sessionId}`,
        { headers: auth })).json()) as { status: string; items: { item_id: number; employee_id: number;
        status: string; final_letter: string | null }[] }
      for (const rest of afterFix.items.filter((i) => i.status !== 'fixed')) {
        await sessionPage.openPack(rest.employee_id)
        await sessionPage.fixFinal(rest.final_letter || 'B', '', 'право фиксации: админ')
        await sessionPage.open(sessionId)
      }
      await sessionPage.expectStatus('Завершена')

      // --- результаты: голоса с именами и сменами, фиксации с именем (4.3) ---
      await sessionPage.openResults()
      await expect(sessionPage.resultRow(firstEmployeeName)).toContainText('увидел лучше')

      // --- финалы в решениях ---
      const decisions = (await (await request.get('/api/v1/decisions',
        { params: { cycle_id: String(cycle.id) }, headers: auth })).json()) as
        { items?: { employee_id: number; final_rating: string }[] } |
        { id: number; employee_id: number; final_rating: string }[]
      const rows = Array.isArray(decisions) ? decisions : decisions.items || []
      const own = rows.find((d) => d.employee_id === firstEmployee)
      expect(own, 'финал сотрудника перенесён в решения').toBeTruthy()
      expect(own!.final_rating.startsWith('C'), 'фиксация лидера C — в решении').toBe(true)
    })
})

import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { USERS, adminAuth, login, resetFreshSessions, REASON } from './helpers'
import { LaunchWizardPage } from './pages/LaunchWizardPage'

/**
 * change reassessment-wizard-late-replace: закрытый мастер переоценки адрес не
 * трогает — то же правило, что Н.11 cycle-launch в соседнем мастере. Мастер создаёт
 * черновик первой правкой после «Показать» (дебаунс 0,6 с) и, когда придёт ответ,
 * дописывает ?draft=N; после запуска ведёт на карточку — оба replace после await.
 * Два окна: ответ пришёл после ухода (draft вписывался в чужой адрес, уводил на
 * карточку) и в полёте ухода (replace внутри guard'а отменял уход — уход надо было
 * нажимать дважды). Мир каждый тест готовит сам и убирает за собой: черновик
 * удаляется, запуск отменяется, сессии сотрудника — hard-delete.
 */

// тимлид Backend: свободен для запуска переоценки (launch-linkage)
const SUBJECT_EMAIL = 'loginov_p_a@itgri.ru'

/** ФИО и id сотрудника по email (id в e2e-мире вычисляются, не хардкодятся). */
async function staffMember(r: APIRequestContext, auth: { Authorization: string }, email: string) {
  const rows = await (await r.get('/api/v1/staff/employees?active=true', { headers: auth })).json() as {
    id: number; email: string; full_name: string }[]
  const row = rows.find((e) => e.email === email)
  if (!row) throw new Error(`сотрудник не найден: ${email}`)
  return row
}

async function cleanupDraft(r: APIRequestContext, auth: { Authorization: string }, draftId: number) {
  const del = await r.delete(`/api/v1/admin/competency-reassessment/draft/${draftId}`, { headers: auth })
  expect(del.status(), 'черновик убран за собой').toBeLessThan(300)
}

const surnameOf = (fullName: string) => fullName.split(' ')[0]!

/** Ответ запроса держим, пока тест не вызовет release; held — запрос ушёл и ждёт. */
async function hold(page: Page, method: string, url: string):
Promise<{ held: Promise<void>; release: () => void }> {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route(url, async (r) => {
    if (r.request().method() === method) await gate
    await r.continue()
  })
  const held = page.waitForRequest(url, { timeout: 10_000 })
    .then((r) => { expect(r.method(), `держим ${method} ${url}`).toBe(method) })
  return { held, release }
}

/** Мастер на шаге 2 по одному сотруднику. Подписку на ответ создания черновика тест
 *  ставит сам до вызова (`wizard.draftCreated()`): черновик уходит через ~0,6 с после
 *  «Показать», и ждать его здесь значило бы пропустить окно ухода. */
async function openDraftStep(wizard: LaunchWizardPage, surname: string) {
  await wizard.openWizard()
  await wizard.search(surname)
  await wizard.show()
}

test('закрытый мастер адрес не трогает: уход завершён — ответ создания черновика не вписывает draft в чужой адрес',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    const emp = await staffMember(request, auth, SUBJECT_EMAIL)
    await resetFreshSessions(request, auth, emp.id) // сотрудник запускаем, каким его держит сид
    await login(page, USERS.admin)
    const wizard = new LaunchWizardPage(page)
    const create = await hold(page, 'POST', '**/competency-reassessment/draft')
    const created = wizard.draftCreated()
    await openDraftStep(wizard, surnameOf(emp.full_name))
    await create.held
    try {
      // ушли в список раздела — смена адреса в том же роут-рекорде, мастер закрыт
      await wizard.gotoSection('/admin/reassessment')
      await expect(wizard.wizard).toHaveCount(0)
      create.release()
      await created
      await page.waitForLoadState('networkidle')
      await expect(page).toHaveURL(/#\/admin\/reassessment$/)
      await expect(wizard.launchesTable).toBeVisible()
    } finally {
      create.release()
      await cleanupDraft(request, auth, await created)
    }
  })

test('закрытый мастер адрес не трогает: ушёл с несохранённой первой правкой — уход завершается с первого раза',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    const emp = await staffMember(request, auth, SUBJECT_EMAIL)
    await resetFreshSessions(request, auth, emp.id)
    await login(page, USERS.admin)
    const wizard = new LaunchWizardPage(page)
    // «Показать» — первая правка: черновик ещё в дебаунсе, уходим до него — guard
    // ухода дожидается создания черновика и его ответа
    const created = wizard.draftCreated()
    await openDraftStep(wizard, surnameOf(emp.full_name))
    try {
      await wizard.gotoSection('/my-review')
      await created
      await expect(page).toHaveURL(/#\/my-review$/)
      await expect(wizard.wizard).toHaveCount(0)
    } finally {
      await cleanupDraft(request, auth, await created)
    }
  })

test('закрытый мастер адрес не трогает: ушёл, пока идёт запуск, — на карточку не уводит',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    const emp = await staffMember(request, auth, SUBJECT_EMAIL)
    await resetFreshSessions(request, auth, emp.id)
    await login(page, USERS.admin)
    const wizard = new LaunchWizardPage(page)
    const created = wizard.draftCreated()
    await openDraftStep(wizard, surnameOf(emp.full_name))
    const launch = await hold(page, 'POST', '**/competency-reassessment/launch')
    const launched = page.waitForResponse((r) => r.url().endsWith('/competency-reassessment/launch')
                                          && r.request().method() === 'POST')
    let draftId = 0
    try {
      draftId = await created
      await expect(wizard.saveState).toContainText('Сохранено')
      await wizard.openLaunchConfirm()
      await wizard.confirmLaunch()
      await launch.held
      // запрос запуска в полёте — уходим в другой раздел
      await wizard.gotoSection('/my-review')
      await expect(wizard.wizard).toHaveCount(0)
      launch.release()
      // запуск удался (иначе «остался там, куда ушёл» ничего не доказывает)
      const res = await launched
      expect(res.status(), `запуск: ${await res.text()}`).toBeLessThan(300)
      await page.waitForLoadState('networkidle')
      await expect(page).toHaveURL(/#\/my-review$/)
    } finally {
      launch.release()
      // запуск мог удаться после падения теста — отменяется, а не остаётся активным
      const res = await launched.then((r) => r.json(), () => null) as { launch_id?: number } | null
      const launchId = res?.launch_id ?? 0
      if (launchId) {
        const cancelled = await request.post(`/api/v1/admin/launches/${launchId}/cancel`,
          { headers: auth, data: { reason: REASON.launchCancel } })
        expect(cancelled.status(), 'запуск отменён за собой').toBe(200)
      } else if (draftId) await cleanupDraft(request, auth, draftId)
      await resetFreshSessions(request, auth, emp.id)
    }
  })

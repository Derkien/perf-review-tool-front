import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, userAuth, USERS } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'

/**
 * Массовый запуск = n единичных (заказчик, 07.12): назначенный без права разметки —
 * не исполнитель; единственный ответственный — сам сотрудник — тоже (себя не
 * оценивает). Причина в «Не включены» — правда о реестре, одной фразой (заказчик
 * 17.12: «причина — нет ответственного, нажимаю ссылку назначить — а ответственные
 * есть, что-то не бьётся»): «Нет ответственного» — только при пустом реестре.
 * Оба оценщика soft демо-мира входят с ролью «сотрудник» (права разметки нет);
 * их роли возвращаются в finally — мир не мусорим.
 */
const ASSESSORS = [
  { email: 'kovalev_t_p@itgri.ru', role: 'line-manager', name: 'Ковалёв Тимур' },
  { email: 'loginov_p_a@itgri.ru', role: 'line-manager', name: 'Логинов Пётр' },
]
// soft-оценку ему обеспечивали только эти двое; сессий у него нет — спек сам
// готовит мир (открытая сессия отсеивает раньше нехватки исполнителя)
const SUBJECT = { email: 'backendov_b_b@itgri.ru', name: 'Бэкендов Борис' }
// функц. руководитель группы android — единственный ответственный за харды
// (сид): свою сессию ей оценивать некому
const SOLE = { email: 'gritsenko_o_v@itgri.ru', name: 'Гриценко Ольга', group: 'android' }

/** роль учётной записи синхронизируется первым же запросом с dev-токеном */
async function enterAs(r: APIRequestContext, user: { email: string; role: string }) {
  const resp = await r.get('/api/v1/auth/me', { headers: await userAuth(r, user) })
  expect(resp.status(), `вход ${user.email}: ${await resp.text()}`).toBe(200)
}

test('мастер запуска называет назначенных без права — причиной, одной фразой, в «Не включены»', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await resetFreshSessions(request, auth, await employeeId(request, SUBJECT.email))
  try {
    for (const a of ASSESSORS) await enterAs(request, { email: a.email, role: 'employee' })

    await login(page, USERS.admin)
    const launches = new ReassessmentPage(page)
    await launches.openWizard()
    // выборку задаёт фильтр группы, поиск по фамилии её сужает (контракт выборки)
    await launches.selectGroup('backend')
    await launches.search(SUBJECT.name.split(' ')[0]!)
    await launches.show()
    // пропущен целиком: не в таблице, а подсвечен в «Не включены» (чистый черновик);
    // «Запустить» недоступна
    await expect(page.getByTestId('wizard-launch-count')).toHaveText('0')
    await expect(page.getByTestId('btn-launch')).toBeDisabled()
    await expect(page.getByTestId('wizard-rows')).not.toContainText(SUBJECT.name)
    // в реестре ответственные стоят — счётчик причин не говорит «нет назначенного»
    await expect(page.getByTestId('draft-skipped')).toContainText(
      'нет исполнителя оценки по типу — 1')
    await page.getByTestId('draft-skipped-open').click()
    const skipped = page.getByTestId('draft-skipped-dialog')
    await expect(skipped).toContainText(SUBJECT.name)
    // кто стоит в реестре и почему не оценивает — в самой фразе причины (та же
    // расшифровка, что в отказе одиночного запуска)
    await expect(skipped).toContainText('Некому оценивать')
    await expect(skipped).toContainText(
      `${ASSESSORS[0].name} (без права разметки), ${ASSESSORS[1].name} (без права разметки)`)
    await expect(skipped).not.toContainText('Нет ответственного')
    // причина решается в реестре версии схемы — ссылка ведёт туда
    await expect(skipped.getByTestId('launch-block-assign-soft')).toBeVisible()
    await page.screenshot({
      animations: 'disabled', path: 'e2e/screenshots/reassessment/08-wizard-no-assessor.png',
    })
  } finally {
    for (const a of ASSESSORS) await enterAs(request, a)
  }
})

test('причина совпадает с реестром: единственный ответственный за тип — сам сотрудник', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const eid = await employeeId(request, SOLE.email)
  await resetFreshSessions(request, auth, eid) // открытая сессия отсеивает раньше исполнителя

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.openWizard()
  await launches.selectGroup(SOLE.group)
  await launches.search(SOLE.name.split(' ')[0]!)
  await launches.show()
  await expect(page.getByTestId('wizard-rows')).not.toContainText(SOLE.name)
  await expect(page.getByTestId('draft-skipped')).toContainText(
    'нет исполнителя оценки по типу — 1')
  await page.getByTestId('draft-skipped-open').click()
  const dialog = page.getByTestId('draft-skipped-dialog')
  await expect(dialog).toContainText(SOLE.name)
  // причина называет суть, а не «нет ответственного» — по ссылке в реестре
  // ответственный ЕСТЬ, и это она сама
  await expect(dialog).toContainText('сам сотрудник')
  await expect(dialog).not.toContainText('Нет ответственного')
  const assign = dialog.getByTestId('launch-block-assign-hard')
  await expect(assign).toHaveAttribute('target', '_blank')
  const href = (await assign.getAttribute('href'))!
  const matrixId = /\/admin\/schemas\/(\d+)/.exec(href)?.[1]
  expect(matrixId, `ссылка ведёт в карточку версии: ${href}`).toBeTruthy()
  const readiness = await request.get(`/api/v1/competencies/schemas/${matrixId}/readiness`, {
    headers: auth,
  })
  const body = (await readiness.json()) as {
    assessors: { hard: { employee_id: number; name: string }[] } }
  // что откроется по ссылке — то и названо причиной: в реестре одна она
  expect(body.assessors.hard.map(({ employee_id, name }) => ({ employee_id, name })))
    .toEqual([{ employee_id: eid, name: SOLE.name }])
  await page.screenshot({
    animations: 'disabled', path: 'e2e/screenshots/reassessment/09-wizard-sole-responsible.png',
  })
})

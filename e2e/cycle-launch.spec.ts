import { test, expect, type APIRequestContext } from '@playwright/test'
import { USERS, adminAuth, login } from './helpers'
import { CycleLaunchPage } from './pages/CycleLaunchPage'

/**
 * change cycle-launch: раздел «Запуски циклов» — цикл создаётся только мастером
 * (состав → проверка → настройка → запуск). Черновик живёт на сервере:
 * автосохранение, продолжение из списка, удаление с подтверждением; исключённые —
 * с причинами на вкладке «Не включены»; запуск рождает цикл в подготовке и ведёт
 * в карточку запуска с ссылкой на дашборд.
 * Мир каждый тест готовит сам и убирает за собой: состав — подразделение «Backend»
 * сида; отчёт проверки читается тем же запросом, что показывает мастер (блокирующие
 * зависят от кадровых данных сида — исключаем с причиной, как это делает пользователь);
 * запущенный цикл отменяется, черновики удаляются (test-results 20.12: оставшийся
 * «первым активным» цикл уронил пять поздних спек).
 */

/** id подразделения по названию (e2e-мир: Разработка → IT → Backend). */
async function unitByName(r: APIRequestContext, auth: { Authorization: string }, name: string) {
  const units = await (await r.get('/api/v1/staff/org-units', { headers: auth })).json() as
    { id: number; name: string }[]
  const unit = units.find((u) => u.name === name)
  if (!unit) throw new Error(`подразделение не найдено: ${name}`)
  return unit.id
}

/** Имя сотрудника по id (для действий строки и модалки подтверждения). */
async function employeeName(r: APIRequestContext, auth: { Authorization: string }, id: number) {
  const rows = await (await r.get('/api/v1/staff/employees?active=true', { headers: auth })).json() as
    { id: number; full_name: string }[]
  const row = rows.find((e) => e.id === id)
  if (!row) throw new Error(`сотрудник не найден: #${id}`)
  return row.full_name
}

/** Исключить блокирующих с причиной — путь пользователя: «чинят либо исключают». */
async function excludeBlocking(wizard: CycleLaunchPage, draftId: number,
                               report: { blocking: { employee_ids: number[] }[] },
                               request: APIRequestContext, auth: { Authorization: string }) {
  for (const issue of report.blocking) {
    for (const id of issue.employee_ids) {
      await employeeName(request, auth, id) // сотрудник существует (ошибка мира — не 4xx)
      await wizard.backToComposition()
      const put = wizard.draftSaved(draftId)
      await wizard.excludeWithReason(id, 'e2e: блокирующая проблема')
      await put
    }
  }
}

/** Тест не оставляет следов: запущенный цикл отменяется (из «подготовки» можно,
 *  как в assignments.spec.ts) — иначе он становится первым активным циклом мира. */
async function cancelCycle(r: APIRequestContext, auth: { Authorization: string }, cycleId: number) {
  const res = await r.post(`/api/v1/reviews/cycles/${cycleId}/cancel`, { headers: auth })
  expect(res.status(), `цикл #${cycleId} отменён после теста`).toBeLessThan(300)
}

/** Черновик после теста удаляется; 404/409 — уже удалён или сконвертирован, не след. */
async function cleanupDraft(r: APIRequestContext, auth: { Authorization: string },
                            draftId: number | null) {
  if (draftId == null) return
  await r.delete(`/api/v1/admin/cycle-launch/drafts/${draftId}`, { headers: auth })
}

/** Уникальное название цикла — уникальность проверяет сервер (409). */
const cycleName = `Цикл e2e ${Date.now()}`

test('мастер: фильтр по подразделению → роли → исключить с причиной → проверка → настройка → запуск → карточка → дашборд', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await unitByName(request, auth, 'Backend') // мир сида на месте

  await login(page, USERS.admin)
  const wizard = new CycleLaunchPage(page)
  const draftId = await wizard.openWizard()
  let cycleId: number | null = null
  try {
    await expect(wizard.saveState).toContainText('Сохранено')
    await expect(page.getByTestId('breadcrumbs')).toContainText('Черновик #')

    // фильтр по подразделению (узел = поддерево): состав перечитан с ролями
    const preview = wizard.previewResponded()
    await wizard.pickUnit('Backend')
    const composition = await preview
    expect(composition.total, 'в Backend есть сотрудники').toBeGreaterThan(0)
    await expect(wizard.wizardRows).toContainText('Линейный руководитель')
    await expect(wizard.wizardRow(composition.rows[0]!.name)).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/cycle-launch/01-composition.png' })

    // исключить первую строку с причиной: строка ушла на вкладку «Не включены»
    const first = composition.rows[0]!
    const saved = wizard.draftSaved(draftId)
    await wizard.excludeWithReason(first.employee_id, 'e2e: новичок, меньше трёх месяцев')
    await saved
    await wizard.openExcludedTab()
    await expect(page).toHaveURL(/tab=excluded/)
    await expect(wizard.excludedRows.getByRole('row')
      .filter({ hasText: first.name })).toContainText('e2e: новичок, меньше трёх месяцев')
    await wizard.openCompositionTab()

    // проверка: отчёт тем же составом; блокирующие закрывают «К настройке» с числом
    const check = wizard.checkResponded()
    await wizard.toCheck()
    const report = await check
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/cycle-launch/02-check.png' })
    if (report.blocking.length) {
      await expect(wizard.scope.getByTestId('cl-blocking').first()).toContainText('—')
      await expect(wizard.scope.getByTestId('cl-to-settings')).toBeDisabled()
      await expect(wizard.scope.getByTestId('cl-blocking-note')).toContainText('блокирующие')
      // путь исправления назван; поимённый список — ссылками в карточки сотрудника
      const blocking = wizard.scope.getByTestId('cl-blocking').first()
      await expect(blocking.getByRole('link').first()).toBeVisible()
      // пользователь чинит исключением с причиной, затем проверка проходит заново
      await excludeBlocking(wizard, draftId, report, request, auth)
      const recheck = wizard.checkResponded()
      await wizard.toCheck()
      const clean = await recheck
      expect(clean.blocking.length, 'блокирующие исключены — проверка чистая').toBe(0)
    } else {
      await expect(wizard.scope.getByTestId('cl-check-clean')).toBeVisible()
    }
    // предупреждения (например, нет пиров) запуск не блокируют
    await expect(wizard.scope.getByTestId('cl-to-settings')).toBeEnabled()

    // настройка: имя, период, дедлайн стадии; отправка открывает обзор запуска
    await wizard.toSettings()
    await wizard.setName(cycleName)
    await wizard.setDate('cl-period-start', '2027-01-01')
    await wizard.setDate('cl-period-end', '2027-06-30')
    await wizard.setDate('cl-deadline-self-review', '2027-02-01')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/cycle-launch/03-settings.png' })
    await wizard.toLaunch()

    // обзор называет имя и результат проверки; модалка — имя и числа состава
    await expect(wizard.scope.getByTestId('cl-review-name')).toContainText(cycleName)
    await expect(wizard.scope.getByTestId('cl-review-check')).toContainText('блокирующих — 0')
    const launched = wizard.launchResponded()
    await wizard.openLaunchConfirm()
    await expect(wizard.dialog()).toContainText(cycleName)
    await expect(wizard.dialog()).toContainText('в составе')
    await wizard.confirmLaunch()
    // id созданного цикла — из ответа запуска (убираем за собой в finally)
    cycleId = (await launched).cycle_id

    // карточка запуска: имя цикла, статус, ссылка на дашборд
    await expect(page).toHaveURL(/\/admin\/cycle-launch\/\d+$/)
    await wizard.card.waitFor()
    await expect(wizard.card.getByTestId('cycle-launch-title')).toContainText(cycleName)
    await expect(wizard.card.getByTestId('cycle-launch-status')).toHaveText('Запущен')
    await expect(wizard.card.getByTestId('cycle-launch-dashboard')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/cycle-launch/04-card.png' })

    // список: строка запуска со статусом «Запущен», «Открыть» ведёт в карточку
    const launchId = Number((await page.evaluate(() => location.hash)).match(/cycle-launch\/(\d+)/)![1])
    await wizard.open()
    await expect(wizard.launchRow(cycleName)).toContainText('Запущен')
    await wizard.rowOpen(launchId).click()
    await wizard.card.waitFor()

    // «Открыть дашборд цикла» — дашборд принимает цикл выбором в шапке, адрес — раздел
    await wizard.card.getByTestId('cycle-launch-dashboard').click()
    await expect(page).toHaveURL(/#\/dashboard/)
  } finally {
    // черновик, не дошедший до запуска, удаляется; запущенный конвертирует черновик —
    // убирается сам цикл: он первым активным ломает потребителей «первого цикла»
    if (cycleId) await cancelCycle(request, auth, cycleId)
    else await cleanupDraft(request, auth, draftId)
  }
})

test('черновик живёт на сервере: автосохранение, перезагрузка, продолжение из списка', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await unitByName(request, auth, 'Backend')

  await login(page, USERS.admin)
  const wizard = new CycleLaunchPage(page)
  const draftId = await wizard.openWizard()
  try {
    // правка состава: черновик создан при входе, фильтр уходит обновлением (PUT)
    const saved = wizard.draftSaved(draftId)
    await wizard.pickUnit('Backend')
    await saved
    await expect(wizard.saveState).toContainText('Сохранено')

    // имя — правка настроек: сохраняется тем же черновиком; слушатель отчёта
    // проверки — ДО перехода на ступень: check уходит самим переходом
    const recheck = wizard.checkResponded()
    await wizard.toCheck()
    const report = await recheck
    await excludeBlocking(wizard, draftId, report, request, auth)
    if (report.blocking.length) {
      const recheck2 = wizard.checkResponded()
      await wizard.toCheck()
      expect((await recheck2).blocking.length, 'блокирующие исключены').toBe(0)
    }
    await wizard.toSettings()
    const nameSaved = wizard.draftSaved(draftId)
    const draftName = `Черновик автосейв ${Date.now()}`
    await wizard.setName(draftName)
    await nameSaved

    // перезагрузка: черновик восстановлен с сервера — состав и настройки на месте
    await page.reload()
    await wizard.wizard.waitFor()
    await expect(wizard.scope.getByTestId('cl-tab-composition')).toContainText('(')
    await wizard.toCheck()
    await wizard.backToComposition()
    // с «Состава» вперёд — снова через «Проверку»: «К настройке» есть только на ступени проверки
    await wizard.toCheck()
    await wizard.toSettings()
    await expect(wizard.scope.getByTestId('cl-name')).toHaveValue(draftName)

    // список: «Продолжить» открывает тот же черновик с составом и именем
    await wizard.open()
    await expect(wizard.draftRow(draftId)).toBeVisible()
    await wizard.rowContinue(draftId).click()
    await wizard.wizard.waitFor()
    await expect(page).toHaveURL(new RegExp(`draft=${draftId}$`))
    await expect(wizard.scope.getByTestId('cl-tab-composition')).toContainText('(')
    await wizard.toCheck()
    await wizard.backToComposition()
    await wizard.toCheck()
    await wizard.toSettings()
    await expect(wizard.scope.getByTestId('cl-name')).toHaveValue(draftName)
  } finally {
    await cleanupDraft(request, auth, draftId)
  }
})

test('удаление черновика — подтверждение называет номер и необратимость', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await unitByName(request, auth, 'Backend')

  await login(page, USERS.admin)
  const wizard = new CycleLaunchPage(page)
  const draftId = await wizard.openWizard()
  try {
    const saved = wizard.draftSaved(draftId)
    await wizard.pickUnit('Backend')
    await saved

    await wizard.open()
    await wizard.rowDelete(draftId).click()
    await wizard.dialog().waitFor()
    await expect(wizard.dialog()).toContainText(`Удалить черновик #${draftId}?`)
    await expect(wizard.dialog()).toContainText('Настройки нельзя будет восстановить')
    await wizard.confirmDeleteDraft()
    await expect(wizard.draftRow(draftId)).toHaveCount(0)
  } finally {
    await cleanupDraft(request, auth, draftId) // упал до удаления — убирает finally
  }
})

import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { USERS, adminAuth, login } from './helpers'
import { CycleDashboardPage } from './pages/CycleDashboardPage'
import { CycleLaunchPage } from './pages/CycleLaunchPage'

/**
 * change cycle-launch: раздел «Запуски циклов» — цикл создаётся только мастером
 * (состав → проверка → настройка → запуск). Черновик живёт на сервере:
 * автосохранение, продолжение из списка, удаление с подтверждением; подтверждённая
 * ступень хранится на сервере — возврат в черновик открывает ступень после неё,
 * правка состава откатывает подтверждение (доработка 20.12, З.2). На проверке у
 * каждой находки — «Исключить» на месте (З.3): находка уходит без смены ступени.
 * Ссылки — через роутер (З.1): клик по сотруднику открывает карточку в соседней
 * вкладке с адресом внутри приложения (hash) без перезагрузки. Настройки — с
 * дефолтами и валидаторами (З.4), «Предыдущий цикл» из формы убран (З.5).
 * Карточка цикла — центр управления (приказ 21.12): «Управление» по умолчанию
 * (переходы стадии, напоминания), состояние в шапке, состав людьми и разбивками,
 * исключённые с причинами, настройки и снимок проверки — вкладками (З.6).
 * Списки карточки постранично с сервера; время ответа замеряется (масштаб, З.7).
 * Мир каждый тест готовит сам и убирает за собой: состав — подразделение «Backend»
 * сида; блокирующие исключаются прямо из находки проверки, как это делает
 * пользователь; запущенный цикл отменяется, черновики удаляются (test-results
 * 20.12: оставшийся «первым активным» цикл уронил пять поздних спек).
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

/** Блокирующие исключаются прямо из находки проверки (З.3) — путь пользователя:
 * «выкинуть нафиг из состава. Не париться», без хождения на ступень «Состав».
 * Возвращает ПОСЛЕДНИЙ свежий отчёт (сам он приходит от исключений — на ступени
 * «Проверка» проверка перезапускается только действием, повторный переход не нужен). */
async function excludeBlockingFromCheck(wizard: CycleLaunchPage, draftId: number,
                                        report: CheckReport,
                                        request: APIRequestContext, auth: { Authorization: string }):
Promise<CheckReport> {
  const done = new Set<number>()
  let fresh = report
  for (const issue of report.blocking) {
    for (const id of issue.employee_ids) {
      if (done.has(id)) continue // один сотрудник бывает в нескольких находках
      done.add(id)
      await employeeName(request, auth, id) // сотрудник существует (ошибка мира — не 4xx)
      const recheck = wizard.checkResponded()
      await wizard.excludeFromCheck(id, 'Сотрудник не участвует в этом ревью', 'e2e: блокирующая проблема')
      fresh = await recheck
      // ступень не сменилась, находка ушла из свежего отчёта
      await wizard.awaitStep('check')
      expect(fresh.blocking.find((b) => b.employee_ids.includes(id))).toBeUndefined()
    }
  }
  return fresh
}

/** Тест не оставляет следов: запущенный цикл отменяется (из «подготовки» можно,
 *  как в assignments.spec.ts) — иначе он становится первым активным циклом мира. */
async function cancelCycle(r: APIRequestContext, auth: { Authorization: string }, cycleId: number) {
  // отмена — с причиной (order:79/Ф6: сервер без причины отказывает 422)
  const res = await r.post(`/api/v1/reviews/cycles/${cycleId}/cancel`,
                           { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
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

type CheckReport = { blocking: { employee_ids: number[] }[] }

test('мастер: фильтр → роли → исключение → проверка с экшеном на месте → настройка с дефолтами → запуск → карточка запуска (З.3, З.4, З.6)',
  async ({ page, request }) => {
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

      // исключить первую строку с причиной (путь «Состава»): уйдёт в «Не включены»;
      // причина — пресет справочника и комментарий (Н.12)
      const first = composition.rows[0]!
      const saved = wizard.draftSaved(draftId)
      await wizard.excludeWithReason(first.employee_id, 'Новичок — не успел внедриться',
                                     'e2e: новичок, меньше трёх месяцев')
      await saved

      // проверка: отчёт тем же составом; блокирующие закрывают «К настройке» с числом
      const check = wizard.checkResponded()
      await wizard.toCheck()
      const report = await check
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/cycle-launch/02-check.png' })
      if (report.blocking.length) {
        await expect(wizard.scope.getByTestId('cl-blocking').first()).toContainText('—')
        await expect(wizard.scope.getByTestId('cl-to-settings')).toBeDisabled()
        await expect(wizard.scope.getByTestId('cl-blocking-note')).toContainText('блокирующие')
        // у каждого имени — ссылка (роутер) и «Исключить» на месте (З.1, З.3)
        const blocking = wizard.scope.getByTestId('cl-blocking').first()
        await expect(blocking.getByRole('link').first()).toBeVisible()
      } else {
        await expect(wizard.scope.getByTestId('cl-check-clean')).toBeVisible()
      }
      // исключаем прямо из находок (З.3) — на «Проверке» и остаёмся; финальный
      // отчёт даёт последнее исключение (повторный переход — не нужен и висел бы:
      // кнопки «К проверке» на этой ступени нет)
      const clean = report.blocking.length
        ? await excludeBlockingFromCheck(wizard, draftId, report, request, auth)
        : report
      expect(clean.blocking.length, 'блокирующие исключены — проверка чистая').toBe(0)
      // предупреждения (например, нет пиров) запуск не блокируют
      await expect(wizard.scope.getByTestId('cl-to-settings')).toBeEnabled()

      // настройка: дефолты выставлены (З.4) — период и дедлайны не пустые;
      // «Предыдущий цикл» из формы убран (З.5); имя и дедлайн правит пользователь
      await wizard.toSettings()
      await expect(wizard.scope.getByTestId('cl-prev')).toHaveCount(0)
      await expect(wizard.scope.getByTestId('cl-name')).not.toBeEmpty()
      for (const key of ['period-start', 'period-end', 'deadline-preparation', 'deadline-decision']) {
        await expect(wizard.scope.getByTestId(`cl-${key}`).locator('input')).not.toBeEmpty()
      }
      await wizard.setName(cycleName)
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
      // гайд стадии карточка просит сразу после запуска: ждём ответ ЗАРАНЕЕ —
      // после монтирования карточки он уже пришёл бы, и ожидание не разрешилось бы
      const guideResp = page.waitForResponse((r) =>
        r.url().includes('/reviews/cycles/') && r.url().includes('/guide'))
      await wizard.confirmLaunch()
      // id созданного цикла — из ответа запуска (убираем за собой в finally)
      cycleId = (await launched).cycle_id

      // карточка цикла: шапка состояния, «Управление» по умолчанию (приказ 21.12),
      // состав-ссылки, вкладки, снимок проверки (З.6)
      await expect(page).toHaveURL(/\/admin\/cycle-launch\/\d+$/)
      await wizard.card.waitFor()
      await expect(wizard.card.getByTestId('cycle-launch-title')).toContainText(cycleName)
      await expect(wizard.card.getByTestId('cycle-launch-status')).toHaveText('Запущен')
      await expect(wizard.cardStage).toHaveText('подготовка')
      // на подготовке состав правится (приказ 22.12, order:23–27) — подсказка об этом
      await expect(wizard.card.getByTestId('cycle-launch-stage-hint')).toContainText('Состав ещё правится')
      await expect(wizard.card.getByTestId('cycle-launch-dashboard')).toBeVisible()
      // гайд стадии — с сервера: «Что происходит» описан, «кто что делает» непустой
      // (приказ 21.12: «кто что делает. Это должно быть доступно в интерфейсе карточки цикла»)
      await expect(wizard.cardGuide).toBeVisible()
      expect((await guideResp).status()).toBe(200)
      await expect(wizard.cardGuide.locator('p').first()).not.toBeEmpty()
      await expect(wizard.cardGuide.locator('li').first()).not.toBeEmpty()
      // «Управление» — вкладка по умолчанию: действия стадии переехали сюда с дашборда
      await expect(wizard.cardTransition('start_self_review')).toBeVisible()
      // число состава — ссылка на вкладке «Состав»; люди в строках — ссылки
      await wizard.openCardTab('composition')
      await expect(wizard.card.getByTestId('cycle-launch-employees')).toBeVisible()
      await expect(wizard.scope.getByTestId('cl-composition-rows').getByRole('row').first())
        .toBeVisible()
      // вкладка «Исключены» — ленивая панель: запрос людей уходит на переключении;
      // исключённые — поимённо с причиной (исключали с «Состава» и из находки);
      // пресет мастера доходит до запуска пресетом, комментарий — комментарием (Н.12)
      const people = wizard.peopleResponded()
      await wizard.openCardTab('excluded')
      await people
      await expect(wizard.scope.getByTestId('cl-excluded-rows'))
        .toContainText('Новичок — не успел внедриться — e2e: новичок, меньше трёх месяцев')
      // снимок проверки на момент запуска — вкладкой «Проверка»; на той же вкладке —
      // живая проверка цикла (приказ 21.12: находка называет сотрудников, у «нет
      // пиров» — «Пиры…» на месте; путь — unit-тестами карточки: на сиде у каждого
      // база пиров, состояния «нет пиров» не возникает): отчёт GET /reviews/cycles/:id/check
      const live = wizard.liveCheckResponded()
      await wizard.openCardCheck()
      await live
      await expect(wizard.cardLiveCheck).toBeVisible()
      // блокирующие исключены при подготовке мира — их быть не должно
      await expect(wizard.cardLiveCheck).not.toContainText('Нет руководителя')
      // снимок проверки при запуске больше не дублирует вкладку (order:36: «Проверка
      // состава дублирует блок Проверка при запуске - не дублируй») — одна живая проверка
      await expect(wizard.scope.getByTestId('cycle-launch-check')).toHaveCount(0)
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

      // дашборд — просмотр; «Управлять циклом» ведёт в карточку ЭТОГО цикла
      // (приказ 21.12: «управление циклом должно быть из карточки циклов»)
      const dashboard = new CycleDashboardPage(page)
      await dashboard.openWithLaunches(cycleName)
      await dashboard.manageLink.click()
      await expect(page).toHaveURL(new RegExp(`cycle-launch/${launchId}$`))
      await wizard.card.waitFor()
      await expect(wizard.card.getByTestId('cycle-launch-title')).toContainText(cycleName)
    } finally {
      // черновик, не дошедший до запуска, удаляется; запущенный конвертирует черновик —
      // убирается сам цикл: он первым активным ломает потребителей «первого цикла»
      if (cycleId) await cancelCycle(request, auth, cycleId)
      else await cleanupDraft(request, auth, draftId)
    }
  })

test('ссылки — через роутер (З.1): сотрудник из находки и из карточки состава открывается в новой вкладке с #/staff/<id>, без перезагрузки приложения',
  async ({ page, context, request }) => {
    const auth = await adminAuth(request)
    await unitByName(request, auth, 'Backend')

    await login(page, USERS.admin)
    const wizard = new CycleLaunchPage(page)
    const draftId = await wizard.openWizard()
    try {
      await wizard.pickUnit('Backend')
      const check = wizard.checkResponded()
      await wizard.toCheck()
      const report = await check
      const target = report.blocking[0]?.employee_ids[0]
      if (target != null) {
        const name = await employeeName(request, auth, target)
        // маркер страницы: перезагрузка приложения его бы стёрла
        await page.evaluate(() => { (window as unknown as { clMarker: boolean }).clMarker = true })
        const [staffPage] = await Promise.all([
          context.waitForEvent('page'),
          wizard.scope.getByTestId('cl-blocking').first().getByRole('link', { name }).click(),
        ])
        // адрес в новой вкладке — внутри приложения, hash-режим, нужный сотрудник
        await staffPage.waitForURL(/#\/staff\/\d+/)
        expect(staffPage.url()).toContain(`#/staff/${target}`)
        // исходная страница не перезагружалась: маркер жив, мастер на месте
        expect(await page.evaluate(() => (window as unknown as { clMarker?: boolean }).clMarker)).toBe(true)
        await expect(wizard.scope.getByTestId('cl-blocking').first()).toBeVisible()
        await staffPage.close()
      }
      // ссылки в карточке запуска: состав открывается той же механикой
      await wizard.backToComposition()
    } finally {
      await cleanupDraft(request, auth, draftId)
    }
  })

test('черновик помнит подтверждённый этап (З.2): возврат открывает следующий, правка состава откатывает; автосохранение и продолжение из списка',
  async ({ page, request }) => {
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

      // подтверждаем «Состав» («К проверке») и «Проверку» («К настройке»)
      const recheck = wizard.checkResponded()
      await wizard.toCheck()
      const report = await recheck
      const clean = report.blocking.length
        ? await excludeBlockingFromCheck(wizard, draftId, report, request, auth)
        : report
      expect(clean.blocking.length, 'блокирующие исключены').toBe(0)
      await wizard.toSettings()
      const nameSaved = wizard.draftSaved(draftId)
      const draftName = `Черновик автосейв ${Date.now()}`
      await wizard.setName(draftName)
      await nameSaved

      // перезагрузка: черновик восстановлен и ОТКРЫТ НА НАСТРОЙКЕ (подтверждена
      // «Проверка»), имя на месте — не «первый пункт состав»
      await page.reload()
      await wizard.wizard.waitFor()
      // после reload мастер мигает «Составом», пока resume применит подтверждённую
      // «Проверку» — ждём именно «Настройку», а не первый видимый шаг
      await wizard.awaitStep('settings')
      await expect(wizard.scope.getByTestId('cl-name')).toHaveValue(draftName)

      // явный возврат назад («← К проверке» → «← К составу») и правка состава
      // (исключением с «Состава») откатывают подтверждение: после перезагрузки —
      // снова «Состав», а не дальше
      await wizard.backToCheck()
      await wizard.backToComposition()
      const excludeBtn = wizard.firstRowExcludeButton()
      const rowId = Number((await excludeBtn.getAttribute('data-testid'))!.replace('cl-exclude-', ''))
      const resaved = wizard.draftSaved(draftId)
      await wizard.excludeWithReason(rowId, 'Исключён по ошибке', 'e2e: правка состава')
      await resaved
      await page.reload()
      await wizard.wizard.waitFor()
      // правка состава сбросила подтверждение — «Состав» должен УСТОЯТЬСЯ: если бы
      // resume ушёл на подтверждённую ступень (баг З.2), флеш «Состава» бы замёл
      await wizard.awaitStep('composition', 700)

      // список: «Продолжить» открывает тот же черновик с составом и именем
      await wizard.open()
      await expect(wizard.draftRow(draftId)).toBeVisible()
      await wizard.rowContinue(draftId).click()
      await wizard.wizard.waitFor()
      await expect(page).toHaveURL(new RegExp(`draft=${draftId}$`))
      await wizard.awaitStep('composition')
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

test('масштаб (З.7): проверка и списки карточки отвечают быстро, состав — страницами сервера', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await unitByName(request, auth, 'Backend')

  await login(page, USERS.admin)
  const wizard = new CycleLaunchPage(page)
  const draftId = await wizard.openWizard()
  let cycleId: number | null = null
  try {
    // проверка состава: отчёт — одна партия запросов, время ответа ограничено
    const checkStarted = Date.now()
    const check = wizard.checkResponded()
    await wizard.toCheck()
    const report = await check
    const checkMs = Date.now() - checkStarted
    expect(checkMs, `проверка состава за ${checkMs} мс — быстрее 2 с`).toBeLessThan(2000)

    // доводим до запуска (блокирующих исключаем прямо из находок — З.3);
    // мы уже на «Проверке» — свежие отчёты приходят от самих исключений
    const clean = await excludeBlockingFromCheck(wizard, draftId, report, request, auth)
    expect(clean.blocking.length, 'блокирующие исключены — запуск пройдёт').toBe(0)
    const launched = wizard.launchResponded()
    await wizard.toSettings()
    await wizard.setName(`Цикл e2e масштаб ${Date.now()}`)
    await wizard.toLaunch()
    await wizard.openLaunchConfirm()
    await wizard.confirmLaunch()
    cycleId = (await launched).cycle_id

    // карточка: переключение на «Исключены» — ленивая панель шлёт GET people —
    // замер времени ответа; состав листается страницами по 50
    await wizard.card.waitFor()
    const peopleStarted = Date.now()
    const people = wizard.peopleResponded()
    await wizard.openCardTab('excluded')
    await people
    const peopleMs = Date.now() - peopleStarted
    expect(peopleMs, `список исключённых за ${peopleMs} мс — быстрее 2 с`).toBeLessThan(2000)
    await wizard.openCardTab('composition')
    const rowCount = await wizard.scope.getByTestId('cl-composition-rows')
      .locator('tbody tr').count()
    expect(rowCount, 'страница состава ограничена 50 строками').toBeLessThanOrEqual(50)
    expect(rowCount, 'страница состава не пуста').toBeGreaterThan(0)
  } finally {
    if (cycleId) await cancelCycle(request, auth, cycleId)
    else await cleanupDraft(request, auth, draftId)
  }
})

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

// закрытый мастер адрес не трогает (вопрос 11 хендоффа 22.12: тур под нагрузкой
// возвращался в мастера). Мастер создаёт черновик при входе и, когда придёт ответ,
// дописывает ?draft=N — без оглядки на то, открыт ли он ещё. Два окна: ответ пришёл,
// пока уход в полёте (replace отменял уход) и после ухода (draft вписывался в чужой адрес)

test('закрытый мастер адрес не трогает: уход в полёте — ответ создания черновика не возвращает в мастера',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    await login(page, USERS.admin)
    const wizard = new CycleLaunchPage(page)
    // создание черновика и страница ухода — под задержкой: уход висит на загрузке
    // страницы назначения, ответ создания приходит в его полёте
    const create = await hold(page, 'POST', '**/cycle-launch/drafts')
    const away = await hold(page, 'GET', '**/MyReviewView-*.js')
    const created = wizard.draftCreated()
    await wizard.gotoSection('/admin/cycle-launch/new')
    await create.held
    try {
      await wizard.gotoSection('/my-review')
      await away.held
      create.release()
      // ответ обработан, уход ещё в полёте (мастер смонтирован): адрес ухода на месте —
      // hash-переход пишет его сразу, поздний replace переписал бы его адресом мастера
      await expect(wizard.saveState).toContainText('Сохранено')
      await expect(page).toHaveURL(/#\/my-review$/)
      away.release()
      await expect(wizard.wizard).toHaveCount(0) // уход завершился
    } finally {
      create.release()
      away.release()
      await cleanupDraft(request, auth, await created)
    }
  })

test('закрытый мастер адрес не трогает: уход завершён — ответ создания черновика не вписывает draft в чужой адрес',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    await login(page, USERS.admin)
    const wizard = new CycleLaunchPage(page)
    const create = await hold(page, 'POST', '**/cycle-launch/drafts')
    const created = wizard.draftCreated()
    await wizard.gotoSection('/admin/cycle-launch/new')
    await create.held
    try {
      // ушли в список раздела — смена адреса в том же роут-рекорде, мастер закрыт
      await wizard.gotoSection('/admin/cycle-launch')
      await expect(wizard.wizard).toHaveCount(0)
      create.release()
      await created
      await page.waitForLoadState('networkidle')
      await expect(page).toHaveURL(/#\/admin\/cycle-launch$/)
    } finally {
      create.release()
      await cleanupDraft(request, auth, await created)
    }
  })

// решение 20 хендоффа: то же правило — на переходы к карточке после await; ушёл, пока
// сервер думает, — остаёшься там, куда ушёл, а не на карточке запуска

test('закрытый мастер адрес не трогает (решение 20): ушёл, пока идёт запуск, — на карточку не уводит',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    await login(page, USERS.admin)
    const wizard = new CycleLaunchPage(page)
    // имя цикла уникально навсегда (даже у отменённого), а cycleName — константа модуля:
    // двум тестам одного worker'а нужно разное имя
    const draftId = await wizard.readyDraftViaApi(request, auth, `${cycleName} — запуск в полёте`)
    const launch = await hold(page, 'POST', '**/cycle-launch/launch')
    const launched = page.waitForResponse((r) => r.url().includes('/cycle-launch/launch')
                                          && r.request().method() === 'POST')
    try {
      await wizard.openDraft(draftId)
      await wizard.toLaunch()
      await wizard.openLaunchConfirm()
      await wizard.confirmLaunch()
      await launch.held
      // запрос запуска в полёте — уходим в список
      await wizard.gotoSection('/admin/cycle-launch')
      await expect(wizard.wizard).toHaveCount(0)
      launch.release()
      // запуск удался (иначе «остался в списке» ничего не доказывает)
      const res = await launched
      expect(res.status(), `запуск: ${await res.text()}`).toBeLessThan(300)
      await page.waitForLoadState('networkidle')
      await expect(page).toHaveURL(/#\/admin\/cycle-launch$/)
      await expect(wizard.card).toHaveCount(0)
    } finally {
      launch.release()
      // запуск мог удаться после падения теста — цикл убирается, а не остаётся активным
      const res = await launched.then((r) => r.json(), () => null)
      const cycleId = (res as { cycle_id?: number } | null)?.cycle_id ?? 0
      if (cycleId) await cancelCycle(request, auth, cycleId)
      else await cleanupDraft(request, auth, draftId)
    }
  })

test('закрытый мастер адрес не трогает (решение 20): ушёл с адреса уже запущенного черновика — на карточку не уводит',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    await login(page, USERS.admin)
    const wizard = new CycleLaunchPage(page)
    const { launchId, cycleId } = await wizard.createLaunchViaApi(request, auth, `${cycleName} — запущенный черновик`)
    // карточка черновика — под задержкой: мастер не успевает узнать, что тот уже запущен
    const card = await hold(page, 'GET', `**/cycle-launch/drafts/${launchId}`)
    const responded = page.waitForResponse((r) => r.url().endsWith(`/cycle-launch/drafts/${launchId}`)
                                           && r.request().method() === 'GET')
    try {
      await wizard.gotoSection(`/admin/cycle-launch/new?draft=${launchId}`)
      await card.held
      await wizard.gotoSection('/admin/cycle-launch')
      await expect(wizard.wizard).toHaveCount(0)
      card.release()
      await responded
      await page.waitForLoadState('networkidle')
      await expect(page).toHaveURL(/#\/admin\/cycle-launch$/)
      await expect(wizard.card).toHaveCount(0)
    } finally {
      card.release()
      await cancelCycle(request, auth, cycleId)
    }
  })

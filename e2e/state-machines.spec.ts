import { expect, test, type APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { CycleSettingsPage } from './pages/CycleSettingsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { StateMachinesPage } from './pages/StateMachinesPage'

/**
 * Разделы «Схемы переходов» и «Журнал переходов» (openspec entity-state-transitions-journal,
 * ред. 3/4 — заказчик 17.12: журнал отдельно, схемы отдельно; машины — переключателем на
 * самой странице): журнал с фильтрами-запросами, плавающей шапкой и «Обновить» в прибитом
 * блоке; страница машины (график по умолчанию, таблица за переключателем, у цикла — схема
 * стадий), ссылки из интерфейсов и окно переходов сущности (D20).
 * Мир — сид scripts/seed_demo.py; переходы спек создаёт сам: свежая сессия Бэкендова
 * (backendov_b_b@itgri.ru, employee) даёт журналу реальный переход.
 */

const SHOTS = 'e2e/screenshots/state-machines'
const SUBJECT = { email: 'backendov_b_b@itgri.ru', name: 'Бэкендов Борис' }

/** свежая сессия сотрудника — источник реального перехода «Запустить сессию» в журнале */
async function freshSession(r: APIRequestContext, employeeIdNum: number): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, employeeIdNum)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: employeeIdNum, goal: 'regular' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  return ((await resp.json()) as { id: number }).id
}

test('журнал — отдельный раздел: показывает реальные переходы; фильтр по типу, поиск и плашки уходят запросами', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  await freshSession(request, eid)

  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  await sm.openJournal()
  expect(page.url()).toContain('/admin/transitions-journal')
  // на странице журнала — только журнал: схем и матриц здесь нет
  await expect(sm.journal).toContainText(SUBJECT.name)
  await expect(sm.journal).toContainText('Запустить сессию')
  await expect(sm.matrix).toHaveCount(0)
  await expect(sm.diagram).toHaveCount(0)

  // фильтр по типу — уходящий запрос entity_type=assessment_session
  const typeResp = sm.waitForJournalParam('entity_type', 'assessment_session')
  await sm.pickType('Ассесмент-сессия')
  expect((await typeResp).status()).toBe(200)
  // поиск по фамилии — параметр q (подстрока названия и номер сущности)
  const qResp = sm.waitForJournalParam('q', 'Бэкендов')
  await sm.filterQ.fill('Бэкендов')
  expect((await qResp).status()).toBe(200)
  // быстрые плашки — period_days=7 параметром
  const periodResp = sm.waitForJournalParam('period_days', '7')
  await sm.chip('period-7').click()
  expect((await periodResp).status()).toBe(200)
  // «Обновить» — в прибитом блоке фильтров: перечитывает выборку с теми же фильтрами
  await expect(sm.refresh).toBeVisible()
  const refreshResp = sm.waitForJournalParam('period_days', '7')
  await sm.refresh.click()
  expect((await refreshResp).status()).toBe(200)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-journal.png` })
})

test('плавающая шапка: при прокрутке журнала фильтры прибиты к верху, заголовки колонок — под ними', async ({ page, request }) => {
  // тест самодостаточен: журнал делает длинным сам (на «бедном» шарде сид даёт мало
  // переходов, странице нечего прокручивать) — несколько циклов «сброс → запуск
  // сессии», каждый пишет строки запуска, сторон, заданий и отмен
  const eid = await employeeId(request, SUBJECT.email)
  for (let i = 0; i < 4; i++) await freshSession(request, eid)

  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  await sm.openJournal()
  // строка данных — по тестиду ячейки: первая строка tbody успевает оказаться строкой
  // «пусто» до прихода страницы (падение 17.12: счёт строк = 1 при 399 в ответе)
  const rows = sm.journalTable.locator('[data-testid^="sm-journal-row-"]')
  await rows.first().waitFor()
  expect(await rows.count(), 'журнал длинный — больше экрана').toBeGreaterThanOrEqual(20)
  // прокручиваем за шапку
  await page.evaluate(() => window.scrollTo(0, 600))
  await page.waitForTimeout(200)
  const stuck = await sm.stickyGeometry()
  expect(stuck.scrollY, 'страница прокрутилась').toBeGreaterThan(0)
  expect(stuck.filtersTop, 'блок фильтров — у верха рабочей области').toBe(0)
  expect(stuck.theadTop, 'заголовки колонок — сразу под блоком фильтров').toBe(stuck.filtersBottom)
  // «Обновить» живёт в прибитом блоке — на прокрутке остаётся на виду
  await expect(sm.refresh).toBeInViewport()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01b-journal-sticky.png` })
})

test('схемы: переключатель машин на одной странице — график по умолчанию, таблица за переключателем; у цикла — тот же график', async ({ page }) => {
  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  await sm.open()
  // без машины в адресе открыта первая машина каталога, она же выбрана в переключателе;
  // машин — семнадцать (машина запуска цикла — change cycle-launch; решение ручного
  // привода кадровых событий и машина пакета импорта — change external-hr-events;
  // черновик и сессия калибровки — change calibration-session-management),
  // первая — пакет импорта: каталог идёт по ходу жизни цикла, а цикл начинается с
  // кадрового пакета; журнала на страницах схем нет
  await expect(page.locator('.sm-type')).toHaveCount(17)
  await expect(sm.journal).toHaveCount(0)
  await expect(sm.title).toHaveText('Пакет импорта')
  await expect(sm.typeCard('import_batch')).toHaveAttribute('aria-selected', 'true')

  // машина сменяется на месте: документ не перезагружается, адрес меняется заменой
  await page.evaluate(() => { (window as unknown as { smMark: number }).smMark = 1 })
  await sm.pickMachine('assessment_session')
  await expect(sm.matrix).toHaveCount(0)
  await expect(sm.typeCard('assessment_session')).toHaveAttribute('aria-selected', 'true')
  expect(await page.evaluate(() => (window as unknown as { smMark?: number }).smMark),
    'страница не перезагружалась').toBe(1)
  await expect(sm.node('open')).toContainText('в работе')
  await expect(sm.edge('launch')).toBeVisible()
  // значок у линии — попап с подробностями перехода: кто, условия, последствия
  await sm.edgeInfo('annul').click()
  await expect(sm.pop).toContainText('Кто')
  await expect(sm.pop).toContainText('Аннулировать сессию')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-type-session-graph.png` })
  // клик вне попапа закрывает его
  await sm.title.click()
  await expect(sm.pop).toHaveCount(0)

  // полоса переключателя прибита к верху: и на прокрутке машина сменяется на месте
  await page.evaluate(() => window.scrollTo(0, 500))
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => window.scrollY), 'страница прокрутилась').toBeGreaterThan(0)
  const strip = await sm.stripGeometry()
  expect(strip.top, 'переключатель — у верха рабочей области').toBe(0)
  await sm.pickMachine('self_review')
  await expect(sm.title).toHaveText('Селф-ревью')
  await page.evaluate(() => window.scrollTo(0, 0))
  // начало и конец каждой линии отмечены: точки у источников, стрелки у целей
  const marks = await sm.diagram.evaluate((el) => ({
    dots: el.querySelectorAll('.sm-dot').length,
    arrows: el.querySelectorAll('.sm-edge > path').length,
  }))
  expect(marks.arrows, 'у каждой линии — стрелка').toBeGreaterThan(0)
  expect(marks.dots, 'точки начала у линий с источниками').toBeGreaterThan(0)
  // переход из нескольких состояний — своя линия из каждого; назад — линия возврата;
  // параллельные переходы (отправить, отклонить правку) — одна линия
  await expect(sm.edge('submit', 'draft')).toHaveAttribute('data-dir', 'fwd')
  await expect(sm.edge('submit', 'edit-open')).toHaveAttribute('data-dir', 'back')
  await expect(sm.edge('submit+decline_edit', 'edit-requested')).toHaveAttribute('data-dir', 'back')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02c-type-self-review-graph.png` })
  // «назад» браузера возвращает туда, откуда пришли в раздел, а не листает машины
  await page.goBack()
  await expect(page).not.toHaveURL(/state-machines/)

  // переключатель «Таблица» — матрица из каталога
  await sm.openType('assessment_session')
  await sm.pickView('Таблица')
  await expect(sm.workflowRow('annul')).toContainText('Аннулировать сессию')
  await expect(sm.diagram).toHaveCount(0)
  await expect(sm.journal).toHaveCount(0)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02b-type-session-table.png` })
  // назад к графику — тем же переключателем
  await sm.pickView('График')
  await expect(sm.diagram).toBeVisible()

  // у цикла — тот же график, что у остальных машин (заказчик 18.12: та же тулза):
  // цепочка стадий сверху вниз, отмена — линией из стадии, возврат — назад (пунктир);
  // значки на плашке линии — гейт и задания, попап — состояние гейта
  await sm.pickMachine('review_cycle')
  await expect(sm.diagram).toBeVisible()
  await expect(sm.matrix).toHaveCount(0)
  await expect(sm.node('preparation')).toContainText('подготовка')
  await expect(sm.edge('create')).toBeVisible()
  await expect(sm.edge('cancel', 'preparation')).toBeVisible()
  await expect(sm.edge('reopen')).toHaveAttribute('data-dir', 'back')
  await expect(sm.badge('assignments', 'start_self_review')).toBeVisible()
  // легенда над графиком: те же значки с подписями словами
  await expect(sm.legendItem('gate-on')).toContainText('Гейт включён — переход заблокирован, пока условие не выполнено')
  await expect(sm.legendItem('gate-off')).toContainText('Гейт выключен — условие не проверяется')
  await expect(sm.legendItem('assignments')).toContainText('Переход создаёт задания')
  const gate = sm.badge('gate', 'start_peer_review')
  await gate.click()
  await expect(sm.pop).toContainText('Гейт «ачивки у всех»')
  // info-пояснение перехода с заданиями перечисляет их (canon assignments-guide)
  await sm.badge('assignments', 'start_self_review').click()
  await expect(sm.pop).toContainText('Создаёт задания: карточка селф-ревью')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-type-cycle.png` })
})

test('ссылки из интерфейсов: реестр и настройки — в раздел схем; «Переходы» из карточки — окно переходов над страницей', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  const sessionId = await freshSession(request, eid)

  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  const sessionsPage = new AssessmentSessionsPage(page)
  // из реестра сессий — на страницу машины сессии (открывается на графике)
  await sessionsPage.open()
  await sessionsPage.scope.getByTestId('sessions-state-machine-link').click()
  await sm.diagram.waitFor()
  expect(page.url()).toContain('/admin/state-machines/assessment_session')

  // из настроек цикла — на страницу цикла (схема переехала из настроек)
  const settings = new CycleSettingsPage(page)
  await settings.open()
  await page.getByTestId('cycle-state-machine-link').click()
  await sm.diagram.waitFor()
  expect(page.url()).toContain('/admin/state-machines/review_cycle')

  // из карточки сотрудника — «Переходы» открывает окно над карточкой, не страницу:
  // запрос журнала — с типом и номером именно этой сессии
  const card = new EmployeeCardPage(page)
  await card.openComp(eid)
  const cardUrl = page.url()
  const resp = page.waitForResponse((r) => {
    if (!r.url().includes('/admin/state-transitions')) return false
    const q = new URL(r.url()).searchParams
    return q.get('entity_type') === 'assessment_session' && q.get('entity_id') === String(sessionId)
  })
  await card.sessionCard.getByTestId('session-transitions-link').click()
  expect((await resp).status()).toBe(200)
  await sm.entityDialog.waitFor()
  await expect(sm.entityDialog).toContainText(`Переходы · Ассесмент-сессия #${sessionId}`)
  await expect(sm.entityJournal).toContainText(SUBJECT.name)
  // карточка не закрыта: адрес тот же, окно поверх неё; закрыл — там же, где был
  expect(page.url(), 'ссылка не уводит из карточки').toBe(cardUrl)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-entity-dialog.png` })
  // ссылка «изучить» — на раздел журнала с этой сущностью, в соседней вкладке
  await expect(sm.entityJournalLink).toHaveAttribute('target', '_blank')
  await expect(sm.entityJournalLink).toHaveAttribute('href',
    new RegExp(`#/admin/transitions-journal\\?entity_type=assessment_session&entity_id=${sessionId}$`))
  await sm.entityDialog.locator('.p-dialog-close-button').click()
  await sm.entityDialog.waitFor({ state: 'hidden' })
  expect(page.url()).toBe(cardUrl)

  // раздел журнала по адресу из окна — журнал сужен до сущности; снятие чипа возвращает тип
  const entityResp = sm.waitForJournalParam('entity_id', String(sessionId))
  await sm.openJournal(`?entity_type=assessment_session&entity_id=${sessionId}`)
  expect((await entityResp).status()).toBe(200)
  await expect(sm.entityChip).toContainText(`Сущность #${sessionId}`)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-journal-entity.png` })
  const typeResp = sm.waitForJournalParam('entity_type', 'assessment_session')
  await page.getByTestId('sm-entity-chip-clear').click()
  expect((await typeResp).status()).toBe(200)
  await expect(sm.entityChip).toHaveCount(0)
  await expect(page).not.toHaveURL(/entity_id=/)
})

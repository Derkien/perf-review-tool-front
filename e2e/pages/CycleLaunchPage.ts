import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'
import { pickOrgUnit } from './OrgUnitPicker'
import { pickReasonPreset, setStatuses } from '../helpers'

/**
 * Раздел «Запуски циклов» (change cycle-launch): список-таблица (/admin/cycle-launch),
 * мастер черновика (/admin/cycle-launch/new?draft=N: «Состав» → «Проверка» →
 * «Настройка» → «Запуск»), карточка цикла (/admin/cycle-launch/:id) — центр
 * управления: вкладка «Управление» (переходы стадии с preflight-стартом,
 * напоминания), состав/настройки/проверка — вкладками. Черновик автосохраняется.
 */
export class CycleLaunchPage extends AdminPage {
  readonly scope: Locator
  readonly launchesTable: Locator
  readonly wizard: Locator
  readonly wizardRows: Locator
  readonly excludedRows: Locator
  readonly card: Locator
  readonly saveState: Locator
  readonly addDialog: Locator
  /** гайд стадии на карточке («Что происходит на стадии» — с сервера). */
  readonly cardGuide: Locator
  /** живая проверка состава на вкладке «Проверка» (отчёт GET /reviews/cycles/:id/check). */
  readonly cardLiveCheck: Locator
  /** preflight-отчёт (старт сбора ачивок) — открыт с карточки */
  readonly preflightDialog: Locator
  readonly preflightStart: Locator

  constructor(page: Page) {
    super(page)
    this.scope = this.panel('Запуски циклов')
    this.launchesTable = this.scope.getByTestId('cycle-launch-table')
    this.wizard = this.scope.getByTestId('cycle-launch-wizard')
    this.wizardRows = this.scope.getByTestId('cl-rows')
    this.excludedRows = this.scope.getByTestId('cl-excluded-rows')
    this.card = this.scope.getByTestId('cycle-launch-card')
    this.saveState = this.scope.getByTestId('cl-save-state')
    this.addDialog = this.page.getByTestId('add-dialog')
    this.cardGuide = this.card.getByTestId('cycle-guide')
    this.cardLiveCheck = this.card.getByTestId('cycle-launch-live-check')
    this.preflightDialog = page.getByTestId('preflight-dialog')
    this.preflightStart = page.getByTestId('preflight-start')
  }

  // --- карточка цикла: управление ---

  /** активная ступень цикла на карточке (плашка в шапке). */
  get cardStage(): Locator {
    return this.card.getByTestId('cycle-launch-stage')
  }

  /** кнопка перехода стадии на вкладке «Управление». */
  cardTransition(name: string): Locator {
    return this.card.getByTestId(`cl-transition-${name}`)
  }

  /** «Напомнить» пресета стадии. */
  cardRemind(code: string): Locator {
    return this.card.getByTestId(`cl-remind-${code}`)
  }

  /** вкладка карточки: composition / excluded / out / settings / check. */
  cardTab(key: 'composition' | 'excluded' | 'out' | 'settings' | 'check'): Locator {
    return this.card.getByTestId(key === 'composition' || key === 'excluded' || key === 'out'
      ? `cl-people-${key}` : `cl-tab-${key}`)
  }

  /** Открыть карточку конкретного запуска (мир создаёт createLaunchViaApi). */
  async openCard(launchId: number) {
    await this.gotoSection(`/admin/cycle-launch/${launchId}`)
    await this.card.waitFor()
  }

  /** Старт сбора ачивок: переход открывает preflight-отчёт (GET — маркер). */
  async openPreflightFromCard() {
    const resp = this.page.waitForResponse(
      (r) => r.url().includes('competency-preflight') && !r.url().includes('apply'))
    await this.cardTransition('start_self_review').click()
    await resp
    await this.preflightDialog.waitFor()
  }

  /** До-джойн (Н10): вкладка «Проверка» → «Ассесменты цикла (до-джойн)» — тот же
   *  preflight-отчёт, решения применяются по строке. Перенесено с дашборда. */
  async openDoJoinFromCard() {
    await this.cardTab('check').click()
    const resp = this.page.waitForResponse(
      (r) => r.url().includes('competency-preflight') && !r.url().includes('apply'))
    await this.scope.getByTestId('cl-dojoin-btn').click()
    await resp
    await this.preflightDialog.waitFor()
  }

  /** Строка отчёта по сотруднику — в окне preflight (строка — не кнопка). */
  preflightRow(employeeId: number): Locator {
    return this.preflightDialog.getByTestId(`preflight-decision-${employeeId}`)
      .locator('xpath=ancestor::tr')
  }

  /** Мир спека через API: черновик на всех активных, блокирующие из проверки —
   *  исключёнными (как делает пользователь из находок), подтверждён до «Настройки». */
  async readyDraftViaApi(request: APIRequestContext, auth: { Authorization: string }, name: string):
  Promise<number> {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const emptySelection = { org_unit_ids: [], functional_groups: [], grades: [],
                             position_ids: [], employee_ids: [] }
    const settings = {
      name,
      period_start: day(0), period_end: day(180),
      stage_deadlines: { preparation: day(14), 'self-review': day(30), 'peer-review': day(45),
                         'leader-assessment': day(60), calibration: day(75), decision: day(90) },
    }
    const draft = await request.post('/api/v1/admin/cycle-launch/drafts',
      { headers: auth, data: { selection: emptySelection, excluded: [], settings, confirmed_step: null } })
    expect(draft.status(), `черновик: ${await draft.text()}`).toBeLessThan(300)
    const draftId = ((await draft.json()) as { id: number }).id
    // блокирующие находки — исключить с причиной, иначе запуск вернёт 409
    const check = await request.post('/api/v1/admin/cycle-launch/check',
      { headers: auth, data: { selection: emptySelection, excluded: [] } })
    expect(check.status()).toBeLessThan(300)
    const report = (await check.json()) as { blocking: { employee_ids: number[] }[] }
    const excluded = [...new Set(report.blocking.flatMap((b) => b.employee_ids))]
      .map((employee_id) => ({ employee_id, reason: 'e2e: блокирующая проблема' }))
    if (excluded.length) {
      const saved = await request.put(`/api/v1/admin/cycle-launch/drafts/${draftId}`,
        { headers: auth, data: { selection: emptySelection, excluded, settings, confirmed_step: 'check' } })
      expect(saved.status(), `исключение блокирующих: ${await saved.text()}`).toBeLessThan(300)
    }
    return draftId
  }

  /** Готовый черновик (readyDraftViaApi), запущенный через API. Возвращает id запуска
   *  и созданного цикла. */
  async createLaunchViaApi(request: APIRequestContext,
                           auth: { Authorization: string },
                           name: string): Promise<{ launchId: number; cycleId: number }> {
    const draftId = await this.readyDraftViaApi(request, auth, name)
    const launched = await request.post('/api/v1/admin/cycle-launch/launch',
      { headers: auth, data: { draft_id: draftId } })
    expect(launched.status(), `запуск: ${await launched.text()}`).toBeLessThan(300)
    const { launch_id: launchId, cycle_id: cycleId } = (await launched.json()) as
      { launch_id: number; cycle_id: number }
    return { launchId, cycleId }
  }

  /** блок снимка проверки при запуске (вкладка «Проверка»). */
  async openCardCheck() {
    await this.cardTab('check').click()
    await this.scope.getByTestId('cycle-launch-live-check').waitFor()
  }

  /** GET живой проверки цикла (вкладка «Проверка» карточки) — отчёт сервера:
   *  предупреждения с кодом и сотрудниками поимённо. */
  liveCheckResponded(): Promise<{ warnings: { code: string; employees: { id: number; name: string }[] }[] }> {
    const responded = this.page.waitForResponse((r) =>
      r.url().includes('/reviews/cycles/') && r.url().includes('/check')
      && r.request().method() === 'GET')
    return responded.then((resp) => resp.json())
  }

  /** строка таблицы состава/исключённых/вне состава на карточке. */
  cardRow(tableTestId: string, fullName: string): Locator {
    return this.scope.getByTestId(tableTestId).getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: new RegExp(`^${fullName}`) }) }).first()
  }

  /** действующие ступени списка (адрес ?tab= меняется без перемонтирования). */
  async openCardTab(key: 'composition' | 'excluded' | 'out') {
    await this.cardTab(key).click()
    await this.scope.getByTestId(`cl-${key}-rows`).waitFor()
  }

  /** кнопка «Исключить из состава» прямо в находке проверки (CL3). */
  excludeIssue(employeeId: number): Locator {
    return this.scope.getByTestId(`cl-exclude-issue-${employeeId}`)
  }

  /** Исключить сотрудника прямо из находки проверки — ступень не меняется. */
  excludeFromCheck(employeeId: number, preset: string, comment = '') {
    return this.excludeIssue(employeeId).click().then(() => this.confirmExclude(preset, comment))
  }

  /** Окно причины исключения мастера (одно для строки «Состава» и находки «Проверки»):
   *  пресет справочника причин исключения + необязательный комментарий (Ф6). */
  private async confirmExclude(preset: string, comment: string) {
    const dialog = this.page.getByTestId('cl-exclude-reason')
    await dialog.waitFor()
    await pickReasonPreset(this.page, preset)
    if (comment) await dialog.getByTestId('reason-comment').fill(comment)
    await dialog.getByTestId('reason-confirm').click()
    await dialog.waitFor({ state: 'hidden' })
  }

  /** GET people (списки карточки) — ответ сервера. */
  peopleResponded(): Promise<{ total: number; rows: { employee_id: number; name: string }[] }> {
    return this.page.waitForResponse(
      (r) => r.url().includes('/cycle-launch/drafts/') && r.url().includes('/people')
             && r.request().method() === 'GET')
      .then(async (r) => await r.json())
  }

  /** Ждём КОНКРЕТНУЮ ступень мастера (мгновенный «первый видимый» не годится:
   *  после reload мастер мигает «Составом», пока resume загрузит card+preview и
   *  применит подтверждённую ступень, а панели Stepper переключаются анимацией).
   *  stableMs — пауза с повторной проверкой: ловит случай, когда после флеша
   *  «Состава» ступень ушла на другую (подтверждённую). */
  async awaitStep(step: 'composition' | 'check' | 'settings' | 'launch', stableMs = 0) {
    const panel = this.scope.getByTestId(`cl-step-${step}`)
    await expect(panel, `ступень «${step}» не стала видимой`).toBeVisible({ timeout: 10_000 })
    if (stableMs > 0) {
      await this.page.waitForTimeout(stableMs)
      await expect(panel, `ступень «${step}» не устоялась — мастер переключился на другую`)
        .toBeVisible({ timeout: 10_000 })
    }
  }

  async open() {
    await this.gotoSection('/admin/cycle-launch')
    await this.launchesTable.waitFor()
  }

  /** Все статусы (Т12): по умолчанию в поле «Статус» выбраны только открытые; спекам
   *  с завершённым циклом — сюда. */
  async showAllStatuses() {
    await setStatuses(this.page, this.launchesTable.getByTestId('cycle-launch-status-filter'), [],
      '/admin/cycle-launch/drafts')
  }

  /** Новый мастер: вход создаёт черновик (POST) — адрес сразу называет его. */
  async openWizard(): Promise<number> {
    const created = this.draftCreated()
    await this.gotoSection('/admin/cycle-launch/new')
    await this.wizard.waitFor()
    return await created
  }

  /** Возобновление черновика по адресу — сюда ведут «Продолжить» и уведомление. */
  async openDraft(draftId: number) {
    await this.gotoSection(`/admin/cycle-launch/new?draft=${draftId}`)
    await this.wizard.waitFor()
  }

  // --- список ---

  /** Строка черновика — по её действию «Продолжить» (у черновика с именем в списке стоит
   *  имя, а не «Черновик #N»; e2e 20.12: строка переименованного черновика не находилась). */
  draftRow(draftId: number): Locator {
    return this.launchesTable.getByRole('row')
      .filter({ has: this.page.getByTestId(`cycle-launch-continue-${draftId}`) })
      .first()
  }

  /** Строка запуска по названию цикла. */
  launchRow(name: string): Locator {
    return this.launchesTable.getByRole('row')
      .filter({ has: this.page.getByText(name, { exact: true }) })
      .first()
  }

  rowContinue(draftId: number): Locator {
    return this.launchesTable.getByTestId(`cycle-launch-continue-${draftId}`)
  }

  rowDelete(draftId: number): Locator {
    return this.launchesTable.getByTestId(`cycle-launch-delete-${draftId}`)
  }

  rowOpen(id: number): Locator {
    return this.launchesTable.getByTestId(`cycle-launch-open-${id}`)
  }

  /** Подтверждение «Удалить черновик» — то же имя действия, что у кнопки строки. */
  async confirmDeleteDraft() {
    await this.dialog().getByRole('button', { name: 'Удалить черновик', exact: true }).click()
  }

  // --- мастер: ступень «Состав» ---

  /** Фильтр подразделения — общим деревом (узел = поддерево). */
  async pickUnit(name: string) {
    await pickOrgUnit(this.page, this.scope.getByTestId('cl-filter-unit'), name)
  }

  /** Строка состава по сотруднику: совпадение — по ячейке «Сотрудник». */
  wizardRow(fullName: string): Locator {
    return this.wizardRows.getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: new RegExp(`^${fullName}`) }) }).first()
  }

  /** Действия строки состава: «Исключить». */
  rowExclude(employeeId: number): Locator {
    return this.scope.getByTestId(`cl-exclude-${employeeId}`)
  }

  /** «Исключить» первой строки состава (id — из тестида кнопки). */
  firstRowExcludeButton(): Locator {
    return this.wizardRows.getByTestId(/^cl-exclude-\d+$/).first()
  }

  /** Действие строки «Не включены»: «Вернуть». */
  rowReturn(employeeId: number): Locator {
    return this.scope.getByTestId(`cl-return-${employeeId}`)
  }

  /** Подвкладка «Не включены» (адрес вкладки — в адресе страницы). */
  async openExcludedTab() {
    await this.scope.getByTestId('cl-tab-excluded').click()
    await this.excludedRows.waitFor()
  }

  /** Подвкладка «Состав» — возврат из «Не включены». */
  async openCompositionTab() {
    await this.scope.getByTestId('cl-tab-composition').click()
    await this.wizardRows.waitFor()
  }

  /** Исключить сотрудника: окно причины (пресет справочника + комментарий). */
  async excludeWithReason(employeeId: number, preset: string, comment = '') {
    await this.rowExclude(employeeId).click()
    await this.confirmExclude(preset, comment)
  }

  /** Добавить сотрудника поимённо из модалки (кандидаты — вне состава). */
  async addEmployee(fullName: string) {
    await this.scope.getByTestId('cl-add').click()
    await this.addDialog.waitFor()
    const row = this.addDialog.getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: fullName, exact: false }) }).first()
    await row.getByRole('button', { name: 'Добавить', exact: true }).click()
    await expect(row).toHaveCount(0)
    await this.addDialog.getByTestId('add-dialog-done').click()
    await this.addDialog.waitFor({ state: 'hidden' })
  }

  /** Поиск по ФИО — по таблице состава, состав не меняет. */
  async searchRow(text: string) {
    await this.scope.getByTestId('cl-q').fill(text)
  }

  // --- ступени: переходы называют цель ---

  async toCheck() {
    await this.scope.getByTestId('cl-to-check').click()
    await this.scope.getByTestId('cl-step-check').waitFor()
  }

  async toSettings() {
    await this.scope.getByTestId('cl-to-settings').click()
    await this.scope.getByTestId('cl-step-settings').waitFor()
  }

  async backToComposition() {
    await this.scope.getByTestId('cl-to-composition').click()
    await this.scope.getByTestId('cl-step-composition').waitFor()
  }

  /** Назад со ступени «Настройка» — явное «← К проверке» (там своё «← К составу»). */
  async backToCheck() {
    await this.scope.getByTestId('cl-back-check').click()
    await this.scope.getByTestId('cl-step-check').waitFor()
  }

  // --- ступень «Настройка» ---

  async setName(name: string) {
    await this.scope.getByTestId('cl-name').fill(name)
  }

  /** Даты — вводом ISO (календарь закрывается Escape, как в мастере переоценки). */
  async setDate(testid: string, iso: string) {
    const field = this.scope.getByTestId(testid).locator('input')
    await field.fill(iso)
    await field.press('Escape')
    await expect(this.page.locator('.p-datepicker-panel')).toHaveCount(0)
  }

  async toLaunch() {
    await this.scope.getByTestId('cl-to-launch').click()
    await this.scope.getByTestId('cl-step-launch').waitFor()
  }

  // --- ступень «Запуск» ---

  async openLaunchConfirm() {
    await this.scope.getByTestId('cl-launch').click()
    await this.dialog().waitFor()
  }

  async confirmLaunch() {
    await this.dialog().getByRole('button', { name: 'Запустить цикл', exact: true }).click()
  }

  // --- запросы черновика: уходят с дебаунсом — ждём заранее ---

  /** POST создания черновика (вход на /new); возвращает id черновика. */
  draftCreated(): Promise<number> {
    return this.page.waitForResponse((r) =>
      r.url().includes('/cycle-launch/drafts') && r.request().method() === 'POST')
      .then((r) => (r.json() as Promise<{ id: number }>).then((b) => b.id))
  }

  /** PUT обновления черновика — правка ушла на сервер (дебаунс 0,6 с). */
  draftSaved(draftId: number): Promise<void> {
    return this.page.waitForResponse((r) =>
      r.url().includes(`/cycle-launch/drafts/${draftId}`) && r.request().method() === 'PUT')
      .then(() => undefined)
  }

  /** POST предпросмотра состава — ответ с составом и исключёнными. */
  previewResponded(): Promise<{ total: number; rows: { employee_id: number; name: string }[];
                              composition_ids: number[];
                              excluded_rows: { employee_id: number; reason: string }[] }> {
    return this.page.waitForResponse((r) =>
      r.url().includes('/cycle-launch/preview') && r.request().method() === 'POST')
      .then(async (r) => await r.json())
  }

  /** POST проверки состава — отчёт с блокирующими и предупреждениями. */
  checkResponded(): Promise<{ blocking: { code: string; count: number; employee_ids: number[] }[];
                              warnings: { code: string; count: number }[] }> {
    return this.page.waitForResponse((r) =>
      r.url().includes('/cycle-launch/check') && r.request().method() === 'POST')
      .then(async (r) => await r.json())
  }

  /** POST запуска черновика — id запуска и созданного цикла (чистка за тестом). */
  launchResponded(): Promise<{ launch_id: number; cycle_id: number }> {
    return this.page.waitForResponse((r) =>
      r.url().includes('/cycle-launch/launch') && r.request().method() === 'POST')
      .then(async (r) => await r.json())
  }
}

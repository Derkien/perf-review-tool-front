import { Locator, Page } from '@playwright/test'
import { pickReasonPreset, setStatuses } from '../helpers'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Запуски» — запуск как сущность (change assessment-launch-linkage):
 * список-таблица (/admin/reassessment), мастер запуска (/admin/reassessment/new:
 * «Кого оцениваем» → «Черновик запуска»), карточка запуска
 * (/admin/reassessment/:id) со встроенным реестром сессий этого запуска.
 */
export class ReassessmentPage extends AdminPage {
  readonly scope: Locator
  readonly launchesTable: Locator
  readonly wizard: Locator
  readonly wizardRows: Locator
  readonly card: Locator
  /** встроенный реестр сессий запуска — тот же компонент реестра, скоуп — карточка
   *  (вкладка «Ассесмент-сессии» живёт в DOM одновременно) */
  readonly cardSessions: Locator

  constructor(page: Page) {
    super(page)
    this.scope = this.panel('Запуски')
    this.launchesTable = this.scope.getByTestId('launches-table')
    this.wizard = this.scope.getByTestId('launch-wizard')
    this.wizardRows = this.scope.getByTestId('wizard-rows')
    this.card = this.scope.getByTestId('launch-card')
    this.cardSessions = this.card.getByTestId('assessment-sessions')
  }

  async open() {
    await this.gotoSection('/admin/reassessment')
    await this.launchesTable.waitFor()
  }

  /** Список запусков целиком на одной странице: пагинатор (по умолчанию 20 строк)
   *  разрезает список, и первая страница сортировки «по возрастанию» — другое
   *  множество строк, чем первая страница порядка по умолчанию. */
  async showAllLaunches() {
    const pager = this.launchesTable.locator('.p-paginator')
    if (!await pager.count()) return
    await pager.locator('.p-select').click()
    await this.page.getByRole('option', { name: '100', exact: true }).click()
  }

  /** Все статусы (Т12): по умолчанию в поле «Статус» выбраны только открытые; спекам
   *  с завершённым/отменённым запуском — сюда. */
  async showAllStatuses() {
    await setStatuses(this.page, this.launchesTable.getByTestId('launch-status-filter'), [],
      '/admin/competency-reassessment/launches')
  }

  async openWizard() {
    await this.open()
    await this.scope.getByTestId('btn-new-launch').click()
    await this.wizard.waitFor()
  }

  /** Карточка запуска по адресу — сюда ведут ссылки сессии, карточки сотрудника, реестра. */
  async openLaunch(launchId: number) {
    await this.gotoSection(`/admin/reassessment/${launchId}`)
    await this.card.waitFor()
  }

  /** Строка запуска по номеру: подпись «Запуск #N» — отдельным элементом. */
  launchRow(launchId: number): Locator {
    return this.launchesTable.getByRole('row')
      .filter({ has: this.page.getByText(`Запуск #${launchId}`, { exact: true }) })
      .first()
  }

  /** «Открыть» в колонке «Действия» строки — единственный путь в карточку из
   *  списка: строка — не кнопка, клик по ней ничего не открывает (заказчик 16.12). */
  async openLaunchFromList(launchId: number) {
    await this.launchesTable.getByTestId(`launch-open-${launchId}`).click()
    await this.card.waitFor()
  }

  /** Номера запусков в порядке строк списка. */
  async launchIds(): Promise<number[]> {
    const labels = await this.launchesTable.locator('tbody tr b').allTextContents()
    return labels.map((t) => Number(t.replace(/\D+/g, ''))).filter((n) => n > 0)
  }

  /** Заголовок колонки списка. */
  header(title: string): Locator {
    return this.launchesTable.locator('th').filter({ hasText: title }).first()
  }

  /** Галочка строки запуска — есть только у активного. */
  checkLaunch(launchId: number): Locator {
    return this.launchesTable.getByTestId(`launches-table-check-${launchId}`)
  }

  /** Массовое действие списка: отмена выбранных активных запусков (панель внизу). */
  bulkCancel(): Locator {
    return this.page.getByTestId('bulk-cancel-launches')
  }

  /** Действие строки: «Отменить запуск» — только у запуска в работе. */
  rowCancel(launchId: number): Locator {
    return this.launchesTable.getByTestId(`launch-cancel-${launchId}`)
  }

  /** Действие строки: «Повторить запуск» — у завершённого и отменённого
   *  (заказчик 16.12: реактивации нет — новый черновик на сервере с составом). */
  rowRepeat(launchId: number): Locator {
    return this.launchesTable.getByTestId(`launch-repeat-${launchId}`)
  }

  /** Строка черновика — «Черновик #N» вместо «Запуск #N» (launch-drafts). */
  draftRow(draftId: number): Locator {
    return this.launchesTable.getByRole('row')
      .filter({ has: this.page.getByText(`Черновик #${draftId}`, { exact: true }) })
      .first()
  }

  /** Действие строки черновика: «Продолжить» — мастер с сохранённым составом. */
  rowContinue(draftId: number): Locator {
    return this.launchesTable.getByTestId(`launch-continue-${draftId}`)
  }

  /** Действие строки черновика: «Удалить» — подтверждение и deleteDraft. */
  rowDelete(draftId: number): Locator {
    return this.launchesTable.getByTestId(`launch-delete-${draftId}`)
  }

  /** Подтверждение «Удалить черновик» — то же имя действия, что у кнопки строки. */
  async confirmDeleteDraft() {
    await this.dialog().getByRole('button', { name: 'Удалить черновик', exact: true }).click()
  }

  /** Кнопка «Повторить запуск» карточки — у завершённого и отменённого. */
  get cardRepeat(): Locator {
    return this.card.getByTestId('launch-repeat')
  }

  async openRowCancel(launchId: number) {
    await this.rowCancel(launchId).click()
    await this.dialog().waitFor()
  }

  /** Переключить тип запусков («Переоценка компетенций» / «Оценка коллег»). */
  async selectKind(label: string) {
    await this.scope.getByTestId('launch-kind-filter').click()
    await this.page.getByRole('option', { name: label }).click()
  }

  // --- мастер: шаг 1 «Кого оцениваем» ---

  /** Фильтр функциональной группы: определяет выборку (контракт выборки —
   *  пересечение фильтров; поиск по фамилии её сужает, сам по себе выборку не задаёт). */
  async selectGroup(label: string) {
    await this.scope.getByTestId('filter-group').click()
    await this.page.getByRole('option', { name: label, exact: true }).click()
  }

  /** Поиск по фамилии в выборке (уходит параметром q). */
  async search(text: string) {
    await this.scope.getByTestId('filter-q').fill(text)
  }

  /** «Показать» — выбрать кандидатов и перейти к проверке списка. */
  async show() {
    await this.scope.getByTestId('btn-show').click()
    await this.scope.getByTestId('wizard-step-2').waitFor()
  }

  // --- мастер: шаг 2 «Черновик запуска» (заказчик 16.12) ---

  /** Строка черновика по сотруднику: совпадение — по ячейке «Сотрудник» (в колонке
   *  «Ответственные» чужой строки то же ФИО встречается как ответственный). */
  wizardRow(name: string): Locator {
    return this.wizardRows.getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: new RegExp(`^${name}`) }) }).first()
  }

  /** Действие строки черновика по доступному имени: «Исключить», «Вернуть», «Убрать». */
  draftAction(name: string, label: 'Исключить' | 'Вернуть' | 'Убрать'): Locator {
    return this.wizardRow(name).getByRole('button', { name: label, exact: true })
  }

  /** Открыть модалку запуска; текст модалки ассертит спек. */
  async openLaunchConfirm() {
    await this.scope.getByTestId('btn-launch').click()
    await this.dialog().waitFor()
  }

  async confirmLaunch() {
    await this.dialog().getByRole('button', { name: 'Запустить', exact: true }).click()
  }

  /** Тело уходящего запроса запуска (точные аргументы ассертит спек). */
  launchRequest(): Promise<{ url: string; body: Record<string, unknown> }> {
    return this.page.waitForRequest((r) =>
      r.url().includes('/competency-reassessment/launch') && r.method() === 'POST'
    ).then((r) => ({ url: r.url(), body: r.postDataJSON() as Record<string, unknown> }))
  }

  // --- карточка запуска ---

  /** Сводка карточки — только цифры (счётчиков-фильтров над таблицей нет:
   *  сужение состава — плашками в строке фильтров встроенного реестра). */
  counter(name: 'employees' | 'tasks'): Locator {
    return this.card.getByTestId(`launch-count-${name}`)
  }

  summary(): Locator {
    return this.card.getByTestId('launch-summary')
  }

  /** Плашка быстрого фильтра состава запуска: с числом, нажатая — aria-pressed. */
  cardChip(name: 'overdue' | 'needs-review' | 'filled' | 'on-approval'): Locator {
    return this.cardSessions.getByTestId(`filter-${name}`)
  }

  cardRowTasks(sessionId: number): Locator {
    return this.cardSessions.getByTestId(`row-tasks-${sessionId}`)
  }

  cardRow(text: string | RegExp): Locator {
    return this.cardSessions.getByRole('row').filter({ hasText: text }).first()
  }

  /** заполненность этапа в строке состава: «самооценка 7/7», «Харды 3/7 · кто» */
  cardProgress(sessionId: number, role: string, typeCode: string): Locator {
    return this.cardSessions.getByTestId(`session-progress-${sessionId}-${role}-${typeCode}`)
  }

  async openCancel() {
    await this.card.getByTestId('launch-cancel').click()
    await this.dialog().waitFor()
  }

  /** Подтверждение «Отменить запуск» (ReasonDialog, Ф6): пресет из справочника
   *  reassessment-cancel-reason обязателен — confirm неактивен без выбора. */
  async confirmCancel(preset = 'Запуск создан по ошибке') {
    await pickReasonPreset(this.page, preset)
    await this.dialog().getByRole('button', { name: 'Отменить запуск', exact: true }).click()
  }

  /** Тело уходящего запроса отмены запуска (точные аргументы ассертит спек). */
  cancelRequest(launchId: number): Promise<{ url: string; body: Record<string, unknown> }> {
    return this.page.waitForRequest((r) => r.method() === 'POST'
      && r.url().endsWith(`/admin/launches/${launchId}/cancel`))
      .then((r) => ({ url: r.url(), body: r.postDataJSON() as Record<string, unknown> }))
  }
}

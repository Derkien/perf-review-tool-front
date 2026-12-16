import { expect, Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Админка → «Ассесмент-сессии»: реестр сессий (фильтры, точечные и массовые
 * аннулирования, отметки) и «Матрица переходов» (change assessment-session-admin-registry).
 * Панели вкладок админки живут в DOM одновременно — контролы вкладки скоупятся
 * на tabpanel; модалки телепортируются в body — ищутся на странице.
 */
export class AssessmentSessionsPage extends AdminPage {
  readonly page: Page
  readonly scope: Locator
  readonly viewSwitch: Locator
  readonly matrix: Locator
  readonly table: Locator
  readonly filterQ: Locator
  readonly filterEndReason: Locator
  readonly filterOverdue: Locator
  readonly bulkAnnul: Locator
  readonly bulkAnnulFiltered: Locator
  readonly dialog: Locator
  readonly annulReason: Locator
  readonly annulComment: Locator
  readonly annulConfirm: Locator
  readonly annulWho: Locator
  readonly annulWhoMore: Locator
  readonly annulWhoLink: Locator
  readonly annulResultsNote: Locator
  readonly annulImpact: Locator
  /** ссылки-«изучить» окна аннулирования — в соседней вкладке (change annul-dialog-context) */
  readonly annulTasksLink: Locator
  readonly annulNotifiedLink: Locator
  readonly annulMarksLink: Locator
  readonly annulVersionLink: Locator
  readonly filterNeedsReview: Locator
  /** фильтр «заполнено» — все стороны подтверждены (change assessment-launch-linkage) */
  readonly filterFilled: Locator
  readonly exportBtn: Locator
  readonly bulkReviewed: Locator
  readonly bulkReviewedFiltered: Locator
  readonly filterOrgUnit: Locator
  readonly bulkExtend: Locator
  readonly bulkExtendFiltered: Locator
  /** модалка разбора сессии (change assessment-review-correction) */
  readonly reviewDialog: Locator
  readonly reviewComment: Locator
  readonly reviewClose: Locator
  /** модалка причины правки оценки (заказчик 16.12) */
  readonly reviewEditDialog: Locator
  readonly reviewEditReason: Locator
  readonly reviewEditOk: Locator

  constructor(page: Page) {
    super(page)
    this.page = page
    this.scope = this.panel('Ассесмент-сессии')
    this.viewSwitch = this.scope.getByTestId('sessions-view')
    this.matrix = this.scope.getByTestId('session-workflow-matrix')
    this.table = this.scope.getByTestId('assessment-sessions')
    this.filterQ = this.scope.getByTestId('filter-q')
    this.filterEndReason = this.scope.getByTestId('filter-end-reason')
    this.filterOverdue = this.scope.getByTestId('filter-overdue')
    this.filterOrgUnit = this.scope.getByTestId('filter-org-unit')
    this.bulkAnnul = this.scope.getByTestId('bulk-annul')
    this.bulkAnnulFiltered = this.scope.getByTestId('bulk-annul-filtered')
    this.dialog = page.getByTestId('annul-dialog')
    this.annulReason = page.getByTestId('annul-reason')
    this.annulComment = page.getByTestId('annul-comment')
    this.annulConfirm = page.getByTestId('annul-confirm')
    this.annulWho = page.getByTestId('annul-who')
    this.annulWhoMore = page.getByTestId('annul-who-more')
    this.annulWhoLink = page.getByTestId('annul-who-link')
    this.annulResultsNote = page.getByTestId('annul-results-note')
    this.annulImpact = page.getByTestId('annul-impact')
    this.annulTasksLink = page.getByTestId('annul-tasks-link')
    this.annulNotifiedLink = page.getByTestId('annul-notified-link')
    this.annulMarksLink = page.getByTestId('annul-marks-link')
    this.annulVersionLink = page.getByTestId('annul-version-link')
    this.filterNeedsReview = this.scope.getByTestId('filter-needs-review')
    this.filterFilled = this.scope.getByTestId('filter-filled')
    this.exportBtn = this.scope.getByTestId('sessions-export')
    this.bulkReviewed = this.scope.getByTestId('bulk-reviewed')
    this.bulkReviewedFiltered = this.scope.getByTestId('bulk-reviewed-filtered')
    this.bulkExtend = this.scope.getByTestId('bulk-extend')
    this.bulkExtendFiltered = this.scope.getByTestId('bulk-extend-filtered')
    this.reviewDialog = page.getByTestId('session-review-dialog')
    this.reviewComment = this.reviewDialog.getByTestId('review-comment')
    this.reviewClose = this.reviewDialog.getByTestId('review-close')
    this.reviewEditDialog = page.getByTestId('review-edit-dialog')
    this.reviewEditReason = this.reviewEditDialog.getByTestId('review-edit-reason')
    this.reviewEditOk = this.reviewEditDialog.getByTestId('review-edit-ok')
  }

  /** Фильтр «Подразделение» (PrimeVue Select): охватывает подчинённые группы.
   *  Точное имя — иначе «IT» ловил бы и группы с этим куском в названии. */
  async pickOrgUnit(name: string) {
    await this.filterOrgUnit.click()
    await this.page.getByRole('option', { name, exact: true }).click()
    await this.page.waitForTimeout(600)
  }

  rowExtend(id: number): Locator {
    return this.table.getByTestId(`row-extend-${id}`)
  }

  /** «Ответственные…» в строке — только открытой сессии (change
   *  assessment-session-responsibles). */
  rowResponsibles(id: number): Locator {
    return this.table.getByTestId(`row-responsibles-${id}`)
  }

  /** Задания сессии в строке — этапы, исполнители, состояния (change
   *  assessment-launch-linkage). */
  rowTasks(id: number): Locator {
    return this.table.getByTestId(`row-tasks-${id}`)
  }

  /** Запуск, создавший сессию, в колонке «Сессия» — ссылкой в карточку запуска
   *  (запуск есть у каждой сессии). */
  sessionLaunch(id: number): Locator {
    return this.table.getByTestId(`session-launch-${id}`)
  }

  /** Чип фильтра «запуск #N» — реестр открыт на сессиях запуска. */
  launchChip(): Locator {
    return this.scope.getByTestId('filter-launch-chip')
  }

  /** Реестр на сессиях одного запуска — ссылкой из списка запусков / из карточки. */
  async openLaunch(launchId: number) {
    await this.gotoSection(`/admin/assessment-sessions?launch_id=${launchId}`)
    await this.launchChip().waitFor()
  }

  /** признак продления в колонке «Дедлайн» */
  sessionExtended(id: number): Locator {
    return this.table.getByTestId(`session-extended-${id}`)
  }

  /** Фильтр «требует разбора» — плашка быстрого фильтра: нажатая = aria-pressed
   *  (текст «требует разбора» есть и у меток строк — цель по тестиду плашки). */
  async setNeedsReview(on: boolean) {
    if ((await this.filterNeedsReview.getAttribute('aria-pressed')) !== String(on)) {
      await this.filterNeedsReview.click()
    }
    await this.page.waitForTimeout(600)
  }

  needsReviewTag(id: number): Locator {
    return this.table.getByTestId(`session-needs-review-${id}`)
  }

  reviewedNote(id: number): Locator {
    return this.table.getByTestId(`session-reviewed-${id}`)
  }

  /** действие строки «Разобрать сессию» — диалог разбора
   *  (change assessment-review-correction) */
  rowReview(id: number): Locator {
    return this.table.getByTestId(`row-review-${id}`)
  }

  /** Модалка разбора сессии: отметки загружены. */
  async openReviewDialog() {
    await this.reviewDialog.waitFor()
    await this.reviewDialog.getByTestId('review-loading').waitFor({ state: 'detached' })
  }

  /** Оценка в колонке модалки разбора (PrimeVue Select): self/manager строки по
   *  порядку; testid ячейки — review-<col>-<item_id>, нужен префиксный поиск.
   *  Смена значения сохраняет не сразу — открывается окно причины правки. */
  async pickReviewMark(col: 'self' | 'manager', itemIndex: number, value: string) {
    await this.reviewDialog.locator(`[data-testid^="review-${col}-"]`)
      .nth(itemIndex).click()
    await this.page.getByRole('option', { name: value }).click()
    await this.reviewEditDialog.waitFor()
    await this.page.waitForTimeout(400)
  }

  /** Вид причины правки оценки — радиокнопки с подписью и пояснением. */
  async pickReviewEditKind(value: 'error' | 'skipped' | 'decision' | 'other') {
    await this.reviewEditDialog.locator(`label[for="review-kind-${value}"]`).click()
    await this.page.waitForTimeout(200)
  }

  /** Пояснение к правке — виден только у видов «смена решения»/«другое». */
  reviewEditExplanation(): Locator {
    return this.reviewEditDialog.getByTestId('review-edit-reason')
  }

  /** Результат разбора — радиокнопки с подписью и пояснением. */
  async pickReviewResolution(value: 'confirmed' | 'corrected') {
    await this.reviewDialog.locator(`label[for="review-res-${value}"]`).click()
    await this.page.waitForTimeout(200)
  }

  /** Подтверждение закрытия разбора (useAppConfirm поверх окна разбора). */
  reviewConfirm(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Закрыть разбор?' })
  }

  async open() {
    await this.gotoSection('/admin/assessment-sessions')
    await this.table.waitFor()
  }

  async openMatrix() {
    await this.gotoSection('/admin/assessment-sessions')
    await this.viewSwitch.getByRole('button', { name: 'Матрица переходов' }).click()
    await this.matrix.waitFor()
  }

  /** Строка матрицы по имени перехода (тестид живёт в первой ячейке строки). */
  workflowRow(name: string): Locator {
    return this.matrix.getByTestId(`workflow-row-${name}`).locator('xpath=ancestor::tr[1]')
  }

  /** Строка реестра по подстроке (обычно `#<id>` сессии). */
  row(text: string | RegExp): Locator {
    return this.table.getByRole('row').filter({ hasText: text }).first()
  }

  sessionStatus(id: number): Locator {
    return this.table.getByTestId(`session-status-${id}`)
  }

  sessionEndReason(id: number): Locator {
    return this.table.getByTestId(`session-end-reason-${id}`)
  }

  rowAnnul(id: number): Locator {
    return this.table.getByTestId(`row-annul-${id}`)
  }

  async checkRow(id: number) {
    await this.table.getByTestId(`assessment-sessions-check-${id}`).click()
  }

  async searchQ(text: string) {
    await this.filterQ.fill(text)
    // дебаунс поиска 300 мс — ждём перезагрузку таблицы
    await this.page.waitForTimeout(600)
  }

  /** Фильтр «Причина» (Select с группами): выбор значения из справочника причин. */
  async pickEndReason(value: string) {
    await this.filterEndReason.click()
    await this.page.getByRole('option', { name: value }).click()
    await this.page.waitForTimeout(600)
  }

  /** Модалка аннулирования после клика по действию: превью и словарь причин загружены. */
  async openAnnulDialog() {
    await this.dialog.waitFor()
    await this.dialog.getByTestId('annul-preview-loading').waitFor({ state: 'detached' })
    await this.annulReason.waitFor()
  }

  /** Причина — выбор из справочника (PrimeVue Select): как выбирает пользователь;
   *  список закрывается до следующего шага (иначе он попадает в скриншот). */
  async pickReason(value: string) {
    await this.annulReason.click()
    await this.page.getByRole('option', { name: value }).click()
    await this.page.getByRole('listbox').waitFor({ state: 'hidden' })
  }
}

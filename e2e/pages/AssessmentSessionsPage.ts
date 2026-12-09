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
  readonly filterOverdue: Locator
  readonly bulkAnnul: Locator
  readonly bulkAnnulFiltered: Locator
  readonly dialog: Locator
  readonly annulReason: Locator
  readonly annulConfirm: Locator
  readonly annulWithResults: Locator
  readonly annulWho: Locator
  readonly annulResultsWarn: Locator

  constructor(page: Page) {
    super(page)
    this.page = page
    this.scope = this.panel('Ассесмент-сессии')
    this.viewSwitch = this.scope.getByTestId('sessions-view')
    this.matrix = this.scope.getByTestId('session-workflow-matrix')
    this.table = this.scope.getByTestId('assessment-sessions')
    this.filterQ = this.scope.getByTestId('filter-q')
    this.filterOverdue = this.scope.getByTestId('filter-overdue')
    this.bulkAnnul = this.scope.getByTestId('bulk-annul')
    this.bulkAnnulFiltered = this.scope.getByTestId('bulk-annul-filtered')
    this.dialog = page.getByTestId('annul-dialog')
    this.annulReason = page.getByTestId('annul-reason')
    this.annulConfirm = page.getByTestId('annul-confirm')
    this.annulWithResults = page.getByTestId('annul-with-results')
    this.annulWho = page.getByTestId('annul-who')
    this.annulResultsWarn = page.getByTestId('annul-results-warn')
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

  /** Модалка аннулирования после клика по действию: превью загружено. */
  async openAnnulDialog() {
    await this.dialog.waitFor()
    await this.dialog.getByTestId('annul-preview-loading').waitFor({ state: 'detached' })
  }
}

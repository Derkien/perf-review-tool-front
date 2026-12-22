import { Locator, Page } from '@playwright/test'
import { pickReasonPreset } from '../helpers'
import { AdminPage } from './AdminPage'

/**
 * Панель «Покрытие схем» (URL-роут /admin/schemas-coverage): AppTable с фильтрами,
 * разнотипная масс-выборка чекбоксами (живёт смену фильтра), MassActionBar,
 * исключение/возврат пары из квалификации.
 */
export class CoveragePage extends AdminPage {
  readonly table: Locator
  readonly massBar: Locator
  readonly statusFilter: Locator
  readonly resetFilters: Locator
  readonly search: Locator

  constructor(page: Page) {
    super(page)
    this.table = page.getByTestId('coverage-table')
    this.massBar = page.locator('.mass-bar')
    this.statusFilter = page.getByTestId('coverage-status-filter')
    this.resetFilters = page.getByTestId('coverage-reset-filters')
    this.search = page.getByTestId('coverage-search')
  }

  async open() {
    await this.gotoSection('/admin/schemas-coverage')
    await this.table.waitFor()
  }

  row(text: string | RegExp): Locator {
    return this.table.locator('tbody tr').filter({ hasText: text }).first()
  }

  async check(row: Locator) {
    await row.locator('[data-testid^="coverage-check-"] input').check()
  }

  async selectStatus(name: string) {
    await this.statusFilter.click()
    await this.page.getByRole('option', { name }).click()
  }

  /** Масс-выгрузка: статус POST-ответа и имя скачанного файла. */
  async exportSelected(): Promise<{ status: number; filename: string }> {
    const exportResp = this.page.waitForResponse((r) => r.url().includes('coverage/export'))
    const download = this.page.waitForEvent('download')
    await this.massBar.getByTestId('coverage-export-btn').click()
    const [resp, file] = await Promise.all([exportResp, download])
    return { status: resp.status(), filename: file.suggestedFilename() }
  }

  async excludeSelected() {
    await this.massBar.getByTestId('coverage-exclude-btn').click()
  }

  /** Выбор причины в окне исключения (ReasonDialog, Ф6): пресет coverage-exclude-reason. */
  async pickExcludeReason(preset: string) {
    await pickReasonPreset(this.page, preset)
  }

  async includeSelected() {
    await this.page.getByTestId('coverage-include-btn').click()
  }
}

import { Locator, Page } from '@playwright/test'

/**
 * Раздел «Сессии и устройства» (/admin/sessions, change auth-sessions-admin):
 * реестр входов с устройств (AppTable) и завершение сессий модалкой причины
 * (ReasonDialog). Пользователю раздел не показывается — только за правом
 * ROLE_R_USER_SESSIONS (order:69/71).
 */
export class UserSessionsPage {
  readonly page: Page
  readonly table: Locator
  readonly empty: Locator
  readonly filterStatus: Locator
  readonly filterDevice: Locator
  readonly filterQ: Locator
  readonly refresh: Locator
  readonly revokeDialog: Locator
  readonly revokeReason: Locator
  readonly revokeComment: Locator
  readonly revokeConfirm: Locator
  readonly revokeCancel: Locator

  constructor(page: Page) {
    this.page = page
    this.table = page.getByTestId('user-sessions')
    this.empty = page.getByTestId('user-sessions-empty')
    // панели всех разделов админки живут в DOM одновременно — фильтры в своём разделе
    this.filterStatus = this.table.getByTestId('filter-status')
    this.filterDevice = this.table.getByTestId('filter-device')
    this.filterQ = this.table.getByTestId('filter-q')
    this.refresh = this.table.locator('.app-table-filters button[aria-label="Обновить"]')
    this.revokeDialog = page.getByTestId('session-revoke-dialog')
    this.revokeReason = page.getByTestId('reason-preset')
    this.revokeComment = page.getByTestId('reason-comment')
    this.revokeConfirm = page.getByTestId('reason-confirm')
    this.revokeCancel = page.getByTestId('reason-cancel')
  }

  async open() {
    await this.page.goto('/#/admin/sessions')
    await this.table.waitFor()
  }

  /** строка реестра с текстом (ФИО, email, IP…) */
  row(text: string | RegExp): Locator {
    return this.table.locator('tbody tr', { hasText: text }).first()
  }

  /** «Завершить сессию» в строке */
  rowRevoke(text: string | RegExp): Locator {
    return this.row(text).locator('[data-testid^="session-revoke-"]').first()
  }

  /** «Завершить все сессии пользователя» в строке */
  rowRevokeAll(text: string | RegExp): Locator {
    return this.row(text).locator('[data-testid^="session-revoke-all-"]').first()
  }

  /** подсказка статуса «завершена» строки (наведением): кто, когда и почему завершил сеанс */
  async hoverFinished(text: string | RegExp): Promise<Locator> {
    await this.row(text).getByText('завершена', { exact: true }).hover()
    return this.page.locator('.p-tooltip').filter({ hasText: 'Причина:' }).last()
  }

  /** выбор причины в модалке (PrimeVue Select: открыть панель → option) */
  async pickReason(label: string) {
    await this.revokeReason.click()
    await this.page.getByRole('option', { name: label, exact: false }).first().click()
  }
}

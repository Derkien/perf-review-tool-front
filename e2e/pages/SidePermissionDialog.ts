import { Locator, Page } from '@playwright/test'

/**
 * Модалка решения по исполнителю без права роли (change
 * competency-assessor-exception): один диалог, два режима — «Оставить на этой
 * сессии» (причина обязательна) и «Отменить разрешение» (последствия до нажатия).
 */
export class SidePermissionDialog {
  readonly page: Page
  readonly root: Locator
  readonly reason: Locator
  readonly confirm: Locator

  constructor(page: Page, mode: 'grant' | 'revoke') {
    this.page = page
    this.root = page.getByTestId('side-permission-dialog')
    this.reason = page.getByTestId('keep-assessor-reason')
    this.confirm = page.getByTestId(mode === 'grant' ? 'keep-assessor-confirm' : 'revoke-permission-confirm')
  }
}

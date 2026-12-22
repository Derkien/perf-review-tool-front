import { Locator, Page } from '@playwright/test'
import { pickReasonPreset } from '../helpers'

/**
 * Модалка решения по исполнителю без права роли (change
 * competency-assessor-exception): один диалог, два режима — «Оставить на этой
 * сессии» (причина обязательна) и «Отменить разрешение» (последствия до нажатия).
 * Отзыв — два окна: `confirm` диалога решения лишь открывает ReasonDialog с
 * пресетом side-permission-revoke-reason (Ф6), запрос уходит из него.
 */
export class SidePermissionDialog {
  readonly page: Page
  readonly root: Locator
  readonly reason: Locator
  readonly confirm: Locator
  /** Окно причины отзыва (ReasonDialog поверх диалога решения). */
  readonly revokeReasonDialog: Locator

  constructor(page: Page, mode: 'grant' | 'revoke') {
    this.page = page
    this.root = page.getByTestId('side-permission-dialog')
    this.reason = page.getByTestId('keep-assessor-reason')
    this.confirm = page.getByTestId(mode === 'grant' ? 'keep-assessor-confirm' : 'revoke-permission-confirm')
    this.revokeReasonDialog = page.getByTestId('revoke-permission-reason-dialog')
  }

  /** Выбор причины отзыва в окне поверх (ReasonDialog, Ф6). */
  async pickRevokeReason(preset: string) {
    await pickReasonPreset(this.page, preset)
  }

  /** Подтвердить отзыв из окна причины (кнопка `reason-confirm`). */
  async confirmRevoke() {
    await this.revokeReasonDialog.getByTestId('reason-confirm').click()
  }
}

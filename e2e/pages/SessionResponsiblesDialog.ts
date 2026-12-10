import { Locator, Page } from '@playwright/test'

/**
 * Модалка «Ответственные сессии» (change assessment-session-responsibles) —
 * общая для карточки сотрудника и реестра сессий. Локаторы состава и действий
 * живут только здесь: спеки описывают сценарий администратора.
 */
export class SessionResponsiblesDialog {
  readonly page: Page
  readonly root: Locator
  readonly actReason: Locator
  readonly actConfirm: Locator
  readonly actCancel: Locator

  constructor(page: Page) {
    this.page = page
    this.root = page.getByTestId('responsibles-dialog')
    this.actReason = page.getByTestId('act-reason')
    this.actConfirm = page.getByTestId('act-confirm')
    this.actCancel = page.getByTestId('act-cancel')
  }

  /** Блок стороны по типу схемы. */
  side(typeCode: string): Locator {
    return this.root.getByTestId(`responsible-side-${typeCode}`)
  }

  /** Строка ответственного (или кандидата) по id сотрудника. */
  row(employeeId: number): Locator {
    return this.root.getByTestId(`responsible-row-${employeeId}`)
  }

  /** Кнопка «Назначить действующим» у способного запасного. */
  actStart(employeeId: number): Locator {
    return this.root.getByTestId(`act-start-${employeeId}`)
  }

  /** Кандидат из реестра снапшота. */
  candidateRow(employeeId: number): Locator {
    return this.root.getByTestId(`candidate-row-${employeeId}`)
  }

  addCandidate(employeeId: number): Locator {
    return this.root.getByTestId(`add-candidate-${employeeId}`)
  }

  /** Подтверждение «Убрать из ответственных» (useAppConfirm) — крестик отмены. */
  removeConfirm(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Убрать из ответственных' })
  }

  /** Заменить действующего запасным с причиной: форма заполнена, действие подтверждено. */
  async replaceActing(spareEmployeeId: number, reason: string) {
    await this.actStart(spareEmployeeId).click()
    await this.actReason.waitFor()
    await this.actReason.fill(reason)
    await this.actConfirm.click()
    await this.page.getByText('Действующим назначен').waitFor()
  }
}

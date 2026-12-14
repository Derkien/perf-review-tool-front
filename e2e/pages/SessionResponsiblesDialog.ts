import { Locator, Page } from '@playwright/test'

/**
 * Модалка «Ответственные сессии» (change assessment-session-responsibles) —
 * общая для карточки сотрудника и реестра сессий. Локаторы состава и действий
 * живут только здесь: спеки описывают сценарий администратора. Состав меняют
 * только события реестра версии и кадров — в модалке одно действие: назначить
 * действующим (заказчик 14.12: без «Кандидатов»).
 */
export class SessionResponsiblesDialog {
  readonly page: Page
  readonly root: Locator
  readonly actReason: Locator
  readonly actConfirm: Locator
  readonly actCancel: Locator
  /** строка результата последнего действия — в самой модалке, не тост */
  readonly notice: Locator

  constructor(page: Page) {
    this.page = page
    this.root = page.getByTestId('responsibles-dialog')
    this.actReason = page.getByTestId('act-reason')
    this.actConfirm = page.getByTestId('act-confirm')
    this.actCancel = page.getByTestId('act-cancel')
    this.notice = page.getByTestId('responsibles-notice')
  }

  /** Блок стороны по типу схемы. */
  side(typeCode: string): Locator {
    return this.root.getByTestId(`responsible-side-${typeCode}`)
  }

  /** Строка ответственного по id сотрудника. */
  row(employeeId: number): Locator {
    return this.root.getByTestId(`responsible-row-${employeeId}`)
  }

  /** Кнопка «Назначить действующим» у способного запасного. */
  actStart(employeeId: number): Locator {
    return this.root.getByTestId(`act-start-${employeeId}`)
  }

  /** Заменить действующего запасным с причиной: форма заполнена, действие подтверждено. */
  async replaceActing(spareEmployeeId: number, reason: string) {
    await this.actStart(spareEmployeeId).click()
    await this.actReason.waitFor()
    await this.actReason.fill(reason)
    await this.actConfirm.click()
    await this.notice.waitFor()
  }
}

import { expect, Locator, Page } from '@playwright/test'
import { ReassessmentPage } from './ReassessmentPage'

/**
 * Мастер запуска — шаг 2 «Черновик запуска» (заказчик 16.12): дедлайн поднят в
 * шапку, строки настраиваются на месте — исключить/вернуть (иконки), убрать из
 * черновика, добавить сотрудника точечным поиском, сменить действующего
 * ответственного у типа сессии. Наследует помощники шага 1 из ReassessmentPage.
 */
export class LaunchWizardPage extends ReassessmentPage {
  /** Дедлайн запуска — в шапке черновика. */
  readonly deadline: Locator

  constructor(page: Page) {
    super(page)
    this.deadline = this.scope.getByTestId('filter-due')
  }

  /** «Добавить сотрудника»: фильтр по фамилии и выбор варианта. */
  async addEmployee(surname: string, fullName: string) {
    await this.scope.getByTestId('draft-add').click()
    await this.page.getByPlaceholder('Фамилия').fill(surname)
    await this.page.getByRole('option', { name: fullName, exact: true }).click()
  }

  /** Селект действующего у типа сессии сотрудника. */
  responsibleSelect(employeeId: number, typeCode: string): Locator {
    return this.scope.getByTestId(`draft-responsible-${employeeId}-${typeCode}`)
  }

  /** Сменить действующего: optionName не задан — последний вариант (не дефолт);
   *  возвращает ФИО выбранного. */
  async pickResponsible(employeeId: number, typeCode: string, optionName?: string): Promise<string> {
    await this.responsibleSelect(employeeId, typeCode).click()
    const options = this.page.getByRole('option')
    const target = optionName
      ? options.filter({ hasText: optionName }).first()
      : options.last()
    const name = ((await target.textContent()) || '').trim()
    await target.click()
    return name
  }

  /** Дедлайн из шапки — в поле датой ISO. Календарь открывается на фокусе поля и
   *  остаётся открытым после Tab и Enter (проверено на live) — закрывает Escape;
   *  открытая панель накрывает «Запустить», клик по кнопке не доходит. */
  async setDeadline(iso: string) {
    await this.deadline.fill(iso)
    await this.deadline.press('Escape')
    await expect(this.page.locator('.p-datepicker-panel')).toHaveCount(0)
  }
}

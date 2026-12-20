import { Locator, Page } from '@playwright/test'

/** Раздел «Сотрудники»: список с фильтрами — в том числе должность (?position=) и
 *  должность АМТ (?amt=) — селектами в блоке фильтров таблицы (приёмка 23.12). */
export class StaffListPage {
  readonly page: Page
  readonly table: Locator
  readonly startableFilter: Locator
  readonly openAssessmentFilter: Locator
  /** фильтр должности — селект в блоке фильтров (значение из адреса, снятие крестиком) */
  readonly positionFilter: Locator
  /** фильтр должности АМТ — селект в блоке фильтров */
  readonly amtFilter: Locator

  constructor(page: Page) {
    this.page = page
    this.table = page.getByTestId('staff')
    this.startableFilter = page.getByTestId('startable-filter')
    this.openAssessmentFilter = page.getByTestId('open-assessment-filter')
    this.positionFilter = page.getByTestId('staff-position-filter')
    this.amtFilter = page.getByTestId('staff-amt-filter')
  }

  async open() {
    await this.page.goto('/#/staff')
    await this.table.waitFor()
  }

  /** Только те, кому доступен запуск ассесмента: нет активной сессии (в работе
   *  или на утверждении) и истёк минимальный период. */
  async onlyStartable() {
    await this.startableFilter.click()
  }

  /** снять фильтр должности: крестик селекта (show-clear) */
  async clearPositionFilter() {
    await this.positionFilter.hover()
    await this.positionFilter.locator('.p-select-clear-icon').click()
  }

  /** снять фильтр должности АМТ */
  async clearAmtFilter() {
    await this.amtFilter.hover()
    await this.amtFilter.locator('.p-select-clear-icon').click()
  }

  rows(name: string): Locator {
    return this.table.getByRole('row').filter({ hasText: name })
  }
}

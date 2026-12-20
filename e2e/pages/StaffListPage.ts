import { Locator, Page } from '@playwright/test'

/** Раздел «Сотрудники»: список с фильтрами, в том числе по должности (?position=). */
export class StaffListPage {
  readonly page: Page
  readonly table: Locator
  readonly startableFilter: Locator
  /** пометка фильтра должности со снятием «Показать всех» */
  readonly positionNote: Locator

  constructor(page: Page) {
    this.page = page
    this.table = page.getByTestId('staff')
    this.startableFilter = page.getByTestId('startable-filter')
    this.positionNote = page.getByTestId('staff-position-note')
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

  /** снять фильтр должности */
  async clearPositionFilter() {
    await this.page.getByTestId('staff-position-clear').click()
  }

  rows(name: string): Locator {
    return this.table.getByRole('row').filter({ hasText: name })
  }
}

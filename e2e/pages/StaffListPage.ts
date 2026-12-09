import { Locator, Page } from '@playwright/test'

/** Раздел «Сотрудники»: список с фильтром «можно запустить». */
export class StaffListPage {
  readonly page: Page
  readonly table: Locator
  readonly startableFilter: Locator

  constructor(page: Page) {
    this.page = page
    this.table = page.getByTestId('staff')
    this.startableFilter = page.getByTestId('startable-filter')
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

  rows(name: string): Locator {
    return this.table.getByRole('row').filter({ hasText: name })
  }
}

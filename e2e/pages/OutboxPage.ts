import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/** Вкладка «Лог рассылки»: журнал доставок уведомлений — фильтры по каналу, статусу и виду. */
export class OutboxPage extends AdminPage {
  readonly table: Locator

  constructor(page: Page) {
    super(page)
    this.table = page.getByTestId('outbox-table')
  }

  async open() {
    // единое правило навигации: раздел — по адресу пункта меню, не кликом по свёрнутой группе
    await this.gotoSection('/admin/outbox')
    await this.table.waitFor()
  }

  firstRow(): Locator {
    return this.table.locator('tbody tr').first()
  }

  async selectChannel(name: string) {
    await this.page.getByTestId('filter-channel').click()
    await this.page.getByRole('option', { name }).click()
  }

  /** фильтр «Вид» — названием вида из каталога (change notifications-admin-registry) */
  async selectKind(title: string) {
    await this.page.getByTestId('filter-event').click()
    await this.page.getByRole('option', { name: title, exact: true }).click()
  }
}

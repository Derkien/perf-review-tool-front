import { Locator, Page } from '@playwright/test'

/**
 * Раздел «Журнал ошибок» (/#/errors, openspec error-journal): журнал сессии — таблица
 * по каркасу AppTable (время, вид, сообщение, код ответа, экран), «Скопировать всё»
 * и «Обновить» в прибитом блоке фильтров. Для держателя ROLE_R_DELIVERY_LOG на той же
 * странице — блок «Сбои доставки» (неотправленные уведомления outbox).
 */
export class ErrorLogPage {
  readonly page: Page
  /** панель журнала ошибок целиком */
  readonly panel: Locator
  readonly table: Locator
  readonly empty: Locator
  /** «Скопировать всё» и «Обновить» — в прибитом блоке фильтров */
  readonly copyAll: Locator
  readonly refresh: Locator
  readonly filterQ: Locator
  /** кнопка журнала ошибок в шапке (Badge со счётчиком или глиф) */
  readonly headerButton: Locator
  /** блок «Сбои доставки» — только с правом журнала рассылки */
  readonly delivery: Locator
  readonly deliveryTable: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.getByTestId('error-log')
    this.table = page.getByTestId('error-log-table')
    this.empty = page.getByTestId('error-log-table-empty')
    this.copyAll = page.getByTestId('error-log-copy-all')
    this.refresh = page.getByTestId('error-log-refresh')
    this.filterQ = page.getByTestId('error-log-q')
    this.headerButton = page.getByTestId('error-log-button')
    this.delivery = page.getByTestId('delivery-failures')
    this.deliveryTable = page.getByTestId('delivery-table')
  }

  async open() {
    await this.page.goto('/#/errors')
    await this.panel.waitFor()
  }

  /** счётчик ошибок в углу кнопки шапки (появляется, когда в журнале есть записи) */
  headerBadge(): Locator {
    return this.page.getByTestId('error-count')
  }

  /** строка журнала с текстом (сообщение, код, экран) */
  row(text: string | RegExp): Locator {
    return this.table.locator('tbody tr', { hasText: text }).first()
  }
}

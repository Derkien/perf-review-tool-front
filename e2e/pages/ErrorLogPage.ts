import { Locator, Page } from '@playwright/test'

/**
 * Раздел «Журнал ошибок» (/#/errors, openspec error-journal): одна таблица ошибок
 * сессии по каркасу AppTable (время, вид, сообщение, код ответа, экран), «Скопировать всё»,
 * «Обновить» и «Очистить журнал» в прибитом блоке фильтров. Вкладок нет (22.12, Н11):
 * сбои доставки — «Лог рассылки» админки (OutboxPage).
 */
export class ErrorLogPage {
  readonly page: Page
  /** панель журнала ошибок целиком */
  readonly panel: Locator
  readonly table: Locator
  readonly empty: Locator
  /** «Скопировать всё», «Обновить» и «Очистить журнал» — в прибитом блоке фильтров */
  readonly copyAll: Locator
  readonly refresh: Locator
  readonly clear: Locator
  readonly filterQ: Locator
  /** кнопка журнала ошибок в шапке (со счётчиком записей или глиф) */
  readonly headerButton: Locator
  /** вкладок и таблицы рассылки на странице быть не должно — локаторы для проверок отсутствия */
  readonly tabs: Locator
  readonly outboxTable: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.getByTestId('error-log')
    this.table = page.getByTestId('error-log-table')
    this.empty = page.getByTestId('error-log-table-empty')
    this.copyAll = page.getByTestId('error-log-copy-all')
    this.refresh = page.getByTestId('error-log-refresh')
    this.clear = page.getByTestId('error-log-clear')
    this.filterQ = page.getByTestId('error-log-q')
    this.headerButton = page.getByTestId('error-log-button')
    this.tabs = page.getByTestId('error-log-tabs')
    this.outboxTable = page.getByTestId('outbox-table')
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

  /** модалка подтверждения «Очистить журнал ошибок» */
  clearConfirm(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Очистить журнал ошибок' })
  }
}

import { Locator, Page } from '@playwright/test'

/**
 * Раздел «Журнал ошибок» (/#/errors, openspec error-journal): вкладки «Ошибки» /
 * «Сбои доставки», активная — в адресе (?tab=). Ошибки сессии — таблица по каркасу
 * AppTable (время, вид, сообщение, код ответа, экран), «Скопировать всё», «Обновить»
 * и «Очистить журнал» в прибитом блоке фильтров. Вкладка «Сбои доставки» (право
 * ROLE_R_DELIVERY_LOG) — тот же журнал рассылки, что в админке, с фильтром
 * «не отправлено» (неотправленные уведомления outbox).
 */
export class ErrorLogPage {
  readonly page: Page
  /** панель журнала ошибок целиком (вкладка «Ошибки») */
  readonly panel: Locator
  /** вкладки раздела: активная — в адресе */
  readonly tabs: Locator
  readonly tabErrors: Locator
  /** вкладка «Сбои доставки» — только у держателя права журнала рассылки */
  readonly tabDelivery: Locator
  readonly table: Locator
  readonly empty: Locator
  /** «Скопировать всё», «Обновить» и «Очистить журнал» — в прибитом блоке фильтров */
  readonly copyAll: Locator
  readonly refresh: Locator
  readonly clear: Locator
  readonly filterQ: Locator
  /** кнопка журнала ошибок в шапке (со счётчиком записей или глиф) */
  readonly headerButton: Locator
  /** журнал рассылки на вкладке «Сбои доставки» (тот же, что в админке) */
  readonly outboxTable: Locator
  readonly outboxStatusFilter: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.getByTestId('error-log')
    this.tabs = page.getByTestId('error-log-tabs')
    this.tabErrors = page.getByTestId('tab-errors')
    this.tabDelivery = page.getByTestId('tab-delivery')
    this.table = page.getByTestId('error-log-table')
    this.empty = page.getByTestId('error-log-table-empty')
    this.copyAll = page.getByTestId('error-log-copy-all')
    this.refresh = page.getByTestId('error-log-refresh')
    this.clear = page.getByTestId('error-log-clear')
    this.filterQ = page.getByTestId('error-log-q')
    this.headerButton = page.getByTestId('error-log-button')
    this.outboxTable = page.getByTestId('outbox-table')
    this.outboxStatusFilter = page.getByTestId('filter-status')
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

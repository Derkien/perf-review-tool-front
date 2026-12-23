import { Locator, Page } from '@playwright/test'

/**
 * Уведомления пользователя (/#/notifications) — журнал по общему каркасу (openspec
 * notifications-journal-table): таблица (время, вид с иконкой, текст, прочтение,
 * действия), поиск и фильтр вида в блоке фильтров, плашка «Непрочитанные · N»,
 * «Прочитать все» и «Обновить» в прибитом блоке. Колокольчик шапки ведёт сюда.
 */
export class NotificationsPage {
  readonly page: Page
  /** панель журнала целиком */
  readonly panel: Locator
  readonly table: Locator
  readonly empty: Locator
  /** фильтры — поля и быстрые плашки */
  readonly filterQ: Locator
  readonly filterEvent: Locator
  /** плашка «Непрочитанные · N» (testid unread-unread) */
  readonly chipUnread: Locator
  /** «Прочитать все» и «Обновить» — в прибитом блоке фильтров */
  readonly readAll: Locator
  readonly refresh: Locator
  /** колокольчик в шапке */
  readonly bell: Locator
  /** счётчик непрочитанных в углу колокольчика (есть, только когда непрочитанные есть) */
  readonly bellCount: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.getByTestId('notifications-journal')
    this.table = page.getByTestId('notifications-table')
    this.empty = page.getByTestId('notifications-table-empty')
    this.filterQ = page.getByTestId('filter-nq')
    this.filterEvent = page.getByTestId('filter-nevent')
    this.chipUnread = page.getByTestId('unread-unread')
    this.readAll = page.getByTestId('notifications-read-all')
    this.refresh = page.getByTestId('notifications-refresh')
    this.bell = page.getByTestId('bell-button')
    this.bellCount = page.getByTestId('unread-count')
  }

  async open() {
    await this.page.goto('/#/notifications')
    await this.panel.waitFor()
  }

  /** все уведомления (Т12/D9: «Непрочитанные» нажата по умолчанию) — снятие
   *  плашки, если нажата; после него видны и прочитанные */
  async showAll() {
    if (await this.chipUnread.getAttribute('aria-pressed') === 'true') {
      await this.chipUnread.click()
    }
  }

  /** открытие кликом по колокольчику, как делает пользователь (сперва приложение
   *  открыто — после login() страница ещё пустая) */
  async openFromBell() {
    await this.page.goto('/')
    await this.bell.waitFor()
    await this.bell.click()
    await this.page.waitForURL((u) => u.hash.includes('/notifications'))
    await this.panel.waitFor()
  }

  /** строки таблицы (без пустого состояния) */
  rows(): Locator {
    return this.table.locator('tbody tr')
  }

  /** фильтр вида — вариант с этим названием вида */
  async pickKind(label: string | RegExp) {
    await this.filterEvent.click()
    await this.page.locator('.p-select-option', { hasText: label }).first().click()
  }

  /** строка уведомления по тексту (заголовок или body) */
  row(text: string | RegExp): Locator {
    return this.table.locator('tbody tr', { hasText: text }).first()
  }

  /** строка по тексту — старое имя метода (ассерты по содержимому строки) */
  item(text: string | RegExp): Locator {
    return this.row(text)
  }

  /** открыть уведомление как пользователь: строка — не кнопка, действие «Открыть» */
  async openItem(text: string | RegExp) {
    await this.row(text).getByTestId(/^notification-open-\d+$/).click()
    await this.page.waitForLoadState()
  }

  /** действие строки: «Открыть» / «Прочитать» */
  openButton(id: number): Locator {
    return this.table.getByTestId(`notification-open-${id}`)
  }

  markButton(id: number): Locator {
    return this.table.getByTestId(`notification-mark-${id}`)
  }

  readTag(id: number): Locator {
    return this.table.getByTestId(`notification-read-${id}`)
  }

  /** ответ листа уведомлений по параметру (unread/event/q) */
  waitForMineParam(param: string, value: string) {
    return this.page.waitForResponse((r) => {
      if (!r.url().includes('/notifications/mine')) return false
      return new URL(r.url()).searchParams.get(param) === value
    })
  }
}

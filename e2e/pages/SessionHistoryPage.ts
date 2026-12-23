import { expect, Locator, Page } from '@playwright/test'

/**
 * «История сессии» (change session-history, приказ 22.12 order:21): страница-агрегат
 * всех действий сессии — лента с типом, актором и переходом к сущности, фильтры по
 * типу и актору в блоке таблицы (Т2/Т3). Гвард правила Н12.
 */
export class SessionHistoryPage {
  readonly page: Page
  readonly table: Locator
  readonly subject: Locator
  readonly typeFilter: Locator
  readonly actorFilter: Locator
  readonly search: Locator
  readonly refresh: Locator
  readonly registryLink: Locator
  /** «← Карточка сессии» — возврат на карточку сотрудника на месте этой сессии */
  readonly cardLink: Locator

  constructor(page: Page) {
    this.page = page
    this.table = page.getByTestId('session-history-table')
    this.subject = page.getByTestId('session-history-subject')
    this.typeFilter = page.getByTestId('session-history-type')
    this.actorFilter = page.getByTestId('session-history-actor')
    this.search = page.getByTestId('session-history-q')
    this.refresh = page.getByTestId('session-history-refresh')
    this.registryLink = page.getByTestId('session-history-registry')
    this.cardLink = page.getByTestId('session-history-card')
  }

  /** открыть страницу напрямую (диплинк приёмки); ждём ленту */
  async open(sessionId: number) {
    await this.page.goto(`/#/sessions/${sessionId}`)
    await this.table.waitFor()
  }

  /** события в ленте (строки таблицы) */
  rows(): Locator {
    return this.table.locator('tbody tr')
  }

  /** значок «открыть карточку» в колонке «Действия» у события типа type */
  openCard(type: string): Locator {
    return this.table.getByTestId(`history-open-${type}`)
  }

  async expectUrl(sessionId: number) {
    await expect(this.page).toHaveURL(new RegExp(`#/sessions/${sessionId}$`))
  }
}

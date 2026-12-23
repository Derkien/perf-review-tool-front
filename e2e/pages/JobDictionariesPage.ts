import { Locator, Page } from '@playwright/test'

/**
 * Справочники должностей админки (change position-dictionaries, приказ 21.12):
 * «Должности» — внутренние должности таблицей, карточка — ставки (наша вилка +
 * маппинг на АМТ + рыночная вилка и «мы vs рынок»); «Должности АМТ» — коды
 * заказчика, карточка — уровни должности (без расшифровок) и рыночные вилки
 * вкладкой, должности со ставками этого кода; уровни и вилки правятся вручную
 * (change amt-manual-edit) — окна уровня и рыночной вилки.
 */
export class JobDictionariesPage {
  readonly page: Page
  readonly positions: Locator
  readonly amt: Locator
  readonly positionCard: Locator
  readonly amtCard: Locator
  readonly bandDialog: Locator
  /** окна ручной правки в карточке должности АМТ (change amt-manual-edit) */
  readonly levelDialog: Locator
  readonly marketDialog: Locator

  constructor(page: Page) {
    this.page = page
    this.positions = page.getByTestId('positions-table')
    this.amt = page.getByTestId('amt-table')
    this.positionCard = page.getByTestId('position-card')
    this.amtCard = page.getByTestId('amt-card')
    this.bandDialog = page.getByTestId('band-dialog')
    this.levelDialog = page.getByTestId('amt-level-dialog')
    this.marketDialog = page.getByTestId('market-band-dialog')
  }

  /** таблица «Уровни должности» карточки должности АМТ */
  levelsTable(): Locator {
    return this.amtCard.getByTestId('amt-levels')
  }

  async openPositions() {
    await this.page.goto('/#/admin/positions')
    await this.positionLinks().first().waitFor()
  }

  async openAmt() {
    await this.page.goto('/#/admin/amt')
    await this.codeLinks().first().waitFor()
  }

  /** названия должностей — ссылки на карточки (строка таблицы не кнопка) */
  positionLinks(): Locator {
    return this.positions.locator('[data-testid^="position-open-"]')
  }

  codeLinks(): Locator {
    return this.amt.locator('[data-testid^="amt-open-"]')
  }

  /** число «Сотрудников» — ссылка на список сотрудников с фильтром должности */
  employeesLink(positionId: number): Locator {
    return this.page.getByTestId(`position-employees-${positionId}`)
  }

  /** коды АМТ должности в таблице «Должности» — ссылки в карточки АМТ (Н5, Q1) */
  positionAmtLinks(positionId: number): Locator {
    return this.positions.locator(`[data-testid^="position-amt-${positionId}-"]`)
  }

  /** число «Должностей» в таблице АМТ — ссылка на список должностей с фильтром (Q2) */
  amtPositionsLink(codeId: number): Locator {
    return this.page.getByTestId(`amt-positions-${codeId}`)
  }

  /** фильтр «Должность АМТ» списка должностей (Т2): селект в блоке фильтров */
  positionsAmtFilter(): Locator {
    return this.page.getByTestId('filter-position-amt')
  }

  /** фильтры ставок карточки должности — селекты в блоке фильтров (Т2) */
  bandGradeFilter(): Locator {
    return this.page.getByTestId('filter-band-grade')
  }

  bandKindFilter(): Locator {
    return this.page.getByTestId('filter-band-kind')
  }

  bandVsFilter(): Locator {
    return this.page.getByTestId('filter-band-vs')
  }

  /** код АМТ в строке ставки — ссылка в карточку должности АМТ */
  bandAmtCodeLink(bandId: number): Locator {
    return this.page.getByTestId(`band-amt-code-${bandId}`)
  }

  /** строка «Должности со ставками этого кода» в карточке АМТ */
  bandsNote(): Locator {
    return this.page.getByTestId('amt-card-bands')
  }

  /** вкладка «Рыночные вилки» карточки должности АМТ */
  marketTab(): Locator {
    return this.amtCard.getByTestId('amt-tab-market')
  }

  /** таблица рыночных вилок вкладки «Рыночные вилки» */
  marketTable(): Locator {
    return this.amtCard.getByTestId('amt-market-bands')
  }

  /** поиск — фильтр в памяти таблицы: поле заполнено, строки пересчитает ассерт теста */
  async searchPositions(text: string) {
    await this.page.getByTestId('filter-position-q').fill(text)
  }

  async searchAmt(text: string) {
    await this.page.getByTestId('filter-amt-q').fill(text)
  }

  async openPosition(id: number) {
    await this.page.getByTestId(`position-open-${id}`).click()
    await this.page.getByTestId('position-card-title').waitFor()
  }

  async openCode(id: number) {
    await this.page.getByTestId(`amt-open-${id}`).click()
    await this.page.getByTestId('amt-card-title').waitFor()
  }

  /** окно новой ставки — пустая форма */
  async openBandDialog() {
    await this.positionCard.getByTestId('band-add').click()
    await this.bandDialog.waitFor()
  }

  /** вкладка «Рыночные вилки» — открытие и ожидание таблицы */
  async openMarketTab() {
    await this.marketTab().click()
    await this.marketTable().waitFor()
  }
}

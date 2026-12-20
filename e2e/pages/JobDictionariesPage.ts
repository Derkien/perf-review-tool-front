import { Locator, Page } from '@playwright/test'

/**
 * Справочники должностей админки (change position-dictionaries): «Должности» —
 * внутренние должности таблицей, карточка — ставки с вилкой и премией; «Должности
 * АМТ» — коды заказчика, карточка — уровни должности и их расшифровка, должности
 * со ставками этого кода.
 */
export class JobDictionariesPage {
  readonly page: Page
  readonly positions: Locator
  readonly amt: Locator
  readonly positionCard: Locator
  readonly amtCard: Locator
  readonly bandDialog: Locator
  readonly levelDialog: Locator

  constructor(page: Page) {
    this.page = page
    this.positions = page.getByTestId('positions-table')
    this.amt = page.getByTestId('amt-table')
    this.positionCard = page.getByTestId('position-card')
    this.amtCard = page.getByTestId('amt-card')
    this.bandDialog = page.getByTestId('band-dialog')
    this.levelDialog = page.getByTestId('amt-level-dialog')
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

  /** код АМТ в строке ставки — ссылка в карточку должности АМТ */
  bandAmtCodeLink(bandId: number): Locator {
    return this.page.getByTestId(`band-amt-code-${bandId}`)
  }

  /** строка «Должности со ставками этого кода» в карточке АМТ */
  bandsNote(): Locator {
    return this.page.getByTestId('amt-card-bands')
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

  /** «Расшифровка» уровня — окно глоссария */
  async openLevel(levelId: number) {
    await this.page.getByTestId(`amt-level-edit-${levelId}`).click()
    await this.levelDialog.waitFor()
  }

  /** окно новой ставки — пустая форма */
  async openBandDialog() {
    await this.positionCard.getByTestId('band-add').click()
    await this.bandDialog.waitFor()
  }

  /** «Добавить расшифровку» у уровня без строки глоссария — окно создания */
  async openLevelAdd(levelId: number) {
    await this.page.getByTestId(`amt-level-add-${levelId}`).click()
    await this.levelDialog.waitFor()
  }
}

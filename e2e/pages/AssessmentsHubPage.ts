import { Locator, Page } from '@playwright/test'

/**
 * Хаб «Оценки» (/#/assessments): очередь карточек заданий, гайд «Как это работает»,
 * вкладка анкет подчинённых для руководителя, счётчик в меню.
 */
export class AssessmentsHubPage {
  readonly page: Page
  readonly menuBadge: Locator
  readonly emptyQueue: Locator
  readonly guideHead: Locator
  readonly subordinatesTab: Locator

  constructor(page: Page) {
    this.page = page
    this.menuBadge = page.locator('a[href="#/assessments"] .p-badge')
    this.emptyQueue = page.getByTestId('empty-queue')
    this.guideHead = page.locator('.guide-head')
    this.subordinatesTab = page.getByRole('tab', { name: 'Анкеты подчинённых' })
  }

  async open() {
    await this.page.goto('/#/assessments')
  }

  /** Легаси-роут /#/peer-review редиректит сюда — проверка переезда. */
  async openFromLegacyPeerReview() {
    await this.page.goto('/#/peer-review')
  }
}

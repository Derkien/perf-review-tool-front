import { Locator, Page } from '@playwright/test'

/**
 * Хаб «Оценки» (/#/assessments): единый список заданий с состояниями, очередь
 * утверждения для утверждающего/админа, гайд «Как это работает», счётчик в меню.
 */
export class AssessmentsHubPage {
  readonly page: Page
  readonly menuBadge: Locator
  readonly emptyQueue: Locator
  readonly guideHead: Locator
  readonly table: Locator
  readonly approvalTable: Locator

  constructor(page: Page) {
    this.page = page
    this.menuBadge = page.locator('a[href="#/assessments"] .p-badge')
    this.emptyQueue = page.getByTestId('empty-queue')
    this.guideHead = page.locator('.guide-head')
    this.table = page.getByTestId('assignments-table')
    this.approvalTable = page.getByTestId('approval-table')
  }

  async open() {
    await this.page.goto('/#/assessments')
  }

  /** Легаси-роут /#/peer-review редиректит сюда — проверка переезда. */
  async openFromLegacyPeerReview() {
    await this.page.goto('/#/peer-review')
  }
}

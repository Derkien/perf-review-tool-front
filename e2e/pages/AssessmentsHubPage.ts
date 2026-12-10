import { Locator, Page } from '@playwright/test'

/**
 * Хаб «Оценки» (/#/assessments): «Требуют действия» (активные, с действием) и
 * «Ожидают» (без действий: причина и ожидаемый шаг) — отдельные таблицы; очередь
 * утверждения для утверждающего/админа, раздел «Требует разбора» (сессии
 * с системными оценками — change assessment-session-review), гайд «Как это
 * работает», счётчик в меню.
 */
export class AssessmentsHubPage {
  readonly page: Page
  readonly menuBadge: Locator
  readonly emptyQueue: Locator
  readonly guideHead: Locator
  readonly table: Locator
  readonly waitingTable: Locator
  readonly activeCount: Locator
  readonly otherCount: Locator
  readonly approvalTable: Locator
  readonly reviewBlock: Locator
  readonly reviewTable: Locator

  constructor(page: Page) {
    this.page = page
    this.menuBadge = page.locator('a[href="#/assessments"] .p-badge')
    this.emptyQueue = page.getByTestId('empty-queue')
    this.guideHead = page.locator('.guide-head')
    this.table = page.getByTestId('assignments-table')
    this.waitingTable = page.getByTestId('waiting-table')
    this.activeCount = page.getByTestId('active-count')
    this.otherCount = page.getByTestId('other-count')
    this.approvalTable = page.getByTestId('approval-table')
    this.reviewBlock = page.getByTestId('review-block')
    this.reviewTable = page.getByTestId('review-table')
  }

  /** Метки неполноценности в строке очереди утверждения (системные оценки, принудительное закрытие). */
  approvalMarks(sessionId: number): Locator {
    return this.approvalTable.getByTestId(`approval-marks-${sessionId}`)
  }

  async open() {
    await this.page.goto('/#/assessments')
  }

  /** Легаси-роут /#/peer-review редиректит сюда — проверка переезда. */
  async openFromLegacyPeerReview() {
    await this.page.goto('/#/peer-review')
  }
}

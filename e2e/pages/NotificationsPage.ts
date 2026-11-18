import { Locator, Page } from '@playwright/test'

/** Уведомления (/#/notifications): in-app журнал; клик по строке ведёт в целевой раздел. */
export class NotificationsPage {
  readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  async open() {
    await this.page.goto('/#/notifications')
  }

  item(text: string | RegExp): Locator {
    return this.page.locator('.item', { hasText: text }).first()
  }
}

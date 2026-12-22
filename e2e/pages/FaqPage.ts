import { Locator, Page } from '@playwright/test'

/**
 * Раздел FAQ (change faq): список статей с поиском слева, статья справа; статья —
 * по адресу /faq/<id>. Схема механики — sm-diagram (StateMachineDiagram), ссылки
 * разделов — блок «Разделы».
 */
export class FaqPage {
  readonly page: Page
  readonly search: Locator
  readonly items: Locator

  constructor(page: Page) {
    this.page = page
    this.search = page.getByTestId('faq-search')
    this.items = page.getByTestId('faq-item')
  }

  async goto(path = '/faq') {
    await this.page.goto(`/#${path}`)
  }

  item(title: string): Locator {
    return this.items.filter({ hasText: title })
  }

  async openArticle(title: string) {
    await this.item(title).click()
    await this.article().waitFor()
  }

  article(): Locator {
    return this.page.getByTestId('faq-article')
  }

  machine(): Locator {
    return this.page.getByTestId('sm-diagram')
  }

  articleLinks(): Locator {
    return this.article().locator('a')
  }
}

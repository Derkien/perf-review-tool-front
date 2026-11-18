import { Locator, Page } from '@playwright/test'

/** «Моё ревью» (/#/my-review): черновик селф-ревью и отправка с подтверждением. */
export class MyReviewPage {
  readonly page: Page
  readonly achievementFields: Locator

  constructor(page: Page) {
    this.page = page
    this.achievementFields = page.getByPlaceholder(/Что сделал/)
  }

  async open() {
    await this.page.goto('/#/my-review')
    // дождаться отрисовки черновика — иначе count() словит 0 строк до загрузки
    await this.achievementFields.first().waitFor()
  }

  async fillAchievement(index: number, text: string) {
    await this.achievementFields.nth(index).fill(text)
  }

  ratingSelect(index: number): Locator {
    return this.page.locator('.rating-select').nth(index)
  }

  /** Выбрать оценку; оверлей прошлого селекта может остаться — берём последний. */
  async setRating(index: number, option: string) {
    await this.ratingSelect(index).click()
    await this.page.locator('.p-select-overlay').last()
      .getByRole('option', { name: option }).click()
    await this.page.keyboard.press('Escape')
  }

  async submit() {
    await this.page.getByRole('button', { name: 'Отправить', exact: true }).click()
    await this.page.getByRole('button', { name: 'Да, отправить' }).click()
  }
}

import { expect, Locator, Page } from '@playwright/test'

/** «Моё ревью» (/#/my-review): черновик селф-ревью и отправка с подтверждением;
 *  возвращённая руководителем анкета — баннер с комментарием и «Отправить снова». */
export class MyReviewPage {
  readonly page: Page
  readonly achievementFields: Locator
  /** баннер возврата: комментарий руководителя виден сотруднику */
  readonly returnedBanner: Locator
  /** «Отправить снова» — та же отправка после возврата */
  readonly resubmitButton: Locator

  constructor(page: Page) {
    this.page = page
    this.achievementFields = page.getByPlaceholder(/Что сделал/)
    this.returnedBanner = page.getByTestId('my-review-returned')
    this.resubmitButton = page.getByTestId('my-review-resubmit')
  }

  async open() {
    await this.page.goto('/#/my-review')
    // дождаться отрисовки черновика — иначе count() словит 0 строк до загрузки
    await this.achievementFields.first().waitFor()
  }

  /** Баннер возврата содержит комментарий руководителя (шаг проверки экраном). */
  async expectReturned(comment: string) {
    await expect(this.returnedBanner).toContainText(comment)
  }

  /** Отправить снова: подтверждение — диалогом текущего шаблона «Моего ревью»;
   *  возвращает уходящий POST /reviews/self для проверки ответа. */
  async resubmit() {
    const posted = this.page.waitForResponse((r) =>
      r.request().method() === 'POST' && r.url().includes('/reviews/self'))
    await this.resubmitButton.click()
    const confirmBtn = this.page.getByRole('button', { name: 'Да, отправить' })
    await confirmBtn.waitFor({ state: 'visible', timeout: 4000 })
      .then(() => confirmBtn.click()).catch(() => {})
    return posted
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

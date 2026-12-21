import { Locator, type Page } from '@playwright/test'

/**
 * Дашборд цикла (/dashboard) — только просмотр состояния (приказ 21.12, Н10):
 * выбор цикла, ссылка «Управлять циклом» в карточку этого цикла. Управления
 * здесь нет: переходы стадии, напоминания и до-джойн (preflight) живут на
 * карточке цикла /admin/cycle-launch/:id.
 */
export class CycleDashboardPage {
  readonly page: Page
  /** селектор цикла в шапке дашборда */
  readonly cyclePick: Locator
  /** «Управлять циклом →» — ссылка в карточку этого цикла (или список запусков) */
  readonly manageLink: Locator

  constructor(page: Page) {
    this.page = page
    this.cyclePick = page.locator('.head-row').getByRole('combobox').first()
    this.manageLink = page.getByTestId('manage-cycle-link')
  }

  /** Дашборд выбранного цикла (уже выбранный — выбор остаётся). */
  async open(cycleName: string | RegExp) {
    await this.page.goto('/#/dashboard')
    await this.cyclePick.click()
    await this.page.getByRole('option', { name: cycleName }).click()
  }

  /** Дашборд цикла + загруженные строки запусков: адрес «Управлять циклом»
   *  зависит от них (карточка ЭТОГО цикла) — кликать по ссылке можно только
   *  после ответа списка. */
  async openWithLaunches(cycleName: string | RegExp) {
    const launches = this.page.waitForResponse((r) =>
      r.url().includes('/cycle-launch/drafts') && r.request().method() === 'GET')
    await this.open(cycleName)
    await launches
  }
}

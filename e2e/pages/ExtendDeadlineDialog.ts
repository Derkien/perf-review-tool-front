import { expect, Locator, Page } from '@playwright/test'

/**
 * Общая модалка продления дедлайна (change assessment-session-deadline-extension):
 * открывается из карточки сотрудника и из реестра сессий; превью сервера —
 * сколько сессий будет продлено; модалки телепортируются в body.
 */
export class ExtendDeadlineDialog {
  readonly page: Page
  readonly dialog: Locator
  readonly date: Locator
  readonly reason: Locator
  readonly preview: Locator
  readonly range: Locator
  readonly empty: Locator
  readonly error: Locator
  readonly confirm: Locator

  constructor(page: Page) {
    this.page = page
    this.dialog = page.getByTestId('extend-deadline-dialog')
    // поле даты — input PrimeVue DatePicker с явным id (data-testid уходит на корень)
    this.date = page.locator('#extend-deadline-date')
    this.reason = page.getByTestId('extend-deadline-reason')
    this.preview = page.getByTestId('extend-deadline-preview')
    this.range = page.getByTestId('extend-deadline-range')
    this.empty = page.getByTestId('extend-deadline-empty')
    this.error = page.getByTestId('extend-deadline-error')
    this.confirm = page.getByTestId('extend-deadline-confirm')
  }

  /** Дата не позже нижней границы календаря (баг приёмки 10.12: не позже нынешнего
   *  дедлайна сессии): пикер её не принимает — подсказка до выбора остаётся,
   *  состояние ошибки не показывается. Уходящие запросы превью проверяет спек. */
  async refuseDate(iso: string) {
    await this.date.click()
    await this.date.fill(iso)
    await this.date.press('Enter')
    await expect(this.preview).toContainText('Выберите дату')
    await expect(this.error).toHaveCount(0)
  }

  /** Дата как её вводит пользователь (ISO, как показываются дедлайны); ждём,
   *  пока превью придёт уже под неё (подсказка до выбора ушла, лоадер кончился).
   *  Для первой даты после открытия — со второй сменой прежний ответ походил бы
   *  под ожидание. */
  async pickDate(iso: string) {
    await this.date.click()
    await this.date.fill(iso)
    await this.date.press('Enter')
    await expect(this.preview).not.toContainText('Выберите дату')
    await expect(this.dialog.getByTestId('extend-deadline-loading')).toHaveCount(0)
  }
}

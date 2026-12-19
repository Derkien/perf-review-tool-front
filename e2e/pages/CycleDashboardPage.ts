import { Locator, Page } from '@playwright/test'

/**
 * Дашборд цикла (/dashboard): выбор цикла и preflight-отчёт ассесментов перед
 * стартом сбора ачивок (change 5) — таблица «участник × находки × решение».
 */
export class CycleDashboardPage {
  readonly page: Page
  /** селектор цикла в шапке дашборда */
  readonly cyclePick: Locator
  /** диалог preflight-отчёта (старт цикла и до-джойн — один и тот же) */
  readonly dialog: Locator
  /** «Начать сбор ачивок (N)» — только в режиме старта */
  readonly start: Locator

  constructor(page: Page) {
    this.page = page
    this.cyclePick = page.locator('.head-row').getByRole('combobox').first()
    this.dialog = page.getByTestId('preflight-dialog')
    this.start = page.getByTestId('preflight-start')
  }

  /** Дашборд выбранного цикла (уже выбранный — выбор остаётся). */
  async open(cycleName: string | RegExp) {
    await this.page.goto('/#/dashboard')
    await this.cyclePick.click()
    await this.page.getByRole('option', { name: cycleName }).click()
  }

  /** «Начать сбор ачивок» → preflight-отчёт; возвращает ответ отчёта — маркер,
   *  что таблица построена по данным сервера. */
  async openPreflight(): Promise<void> {
    const resp = this.page.waitForResponse((r) =>
      r.url().includes('competency-preflight') && !r.url().includes('apply'))
    await this.page.getByRole('button', { name: 'Начать сбор ачивок' }).click()
    await resp
    await this.dialog.waitFor()
  }

  /** Закрыть отчёт без старта («Отмена»). */
  async closePreflight() {
    await this.dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
    await this.dialog.waitFor({ state: 'hidden' })
  }

  /** Строка участника — по селектору решения в строке (строка — не кнопка). */
  row(employeeId: number): Locator {
    return this.dialog.getByTestId(`preflight-decision-${employeeId}`)
      .locator('xpath=ancestor::tr')
  }

  /** Устаревшие версии снапшота хвоста — поимённо (тип · роль · номер). */
  staleVersions(sessionId: number): Locator {
    return this.dialog.getByTestId(`tail-stale-${sessionId}`)
  }
}

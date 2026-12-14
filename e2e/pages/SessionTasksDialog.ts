import { Locator, Page } from '@playwright/test'

/**
 * Модалка «Задания сессии» (change assessment-launch-linkage): по каждому этапу —
 * исполнитель и состояние задания; открывается из реестра сессий и из состава
 * запуска. Модалки телепортируются в body.
 */
export class SessionTasksDialog {
  readonly page: Page
  readonly dialog: Locator
  readonly rows: Locator

  constructor(page: Page) {
    this.page = page
    this.dialog = page.getByTestId('session-tasks-dialog')
    // строки тела: заголовок — в thead, не в tbody
    this.rows = page.getByTestId('session-tasks').locator('.p-datatable-tbody > tr')
  }

  /** Строка этапа («Самооценка», «Оценка · hard», «Утверждение»). */
  stage(label: string): Locator {
    return this.rows.filter({ hasText: label }).first()
  }

  async close() {
    await this.dialog.locator('.p-dialog-header-button-close').click()
    await this.dialog.waitFor({ state: 'hidden' })
  }
}

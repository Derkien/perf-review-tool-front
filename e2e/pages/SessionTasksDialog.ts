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

  /** Ссылка этапа — в реестр заданий на строку этого задания (адрес с
   *  ?assignment_id=N); переход закрывает окно. */
  stageLink(label: string): Locator {
    return this.stage(label).getByTestId(/^task-link-\d+$/)
  }

  /** «Все задания сессии →» — реестр заданий, суженный до этой сессии
   *  (?session_ids=N); переход закрывает окно (заказчик 17.12). */
  allLink(): Locator {
    return this.dialog.getByTestId('session-tasks-all-link')
  }

  /** Номер задания строки этапа (из тестида ссылки). */
  async stageTaskId(label: string): Promise<number> {
    const testid = await this.stageLink(label).getAttribute('data-testid')
    return Number(testid!.replace('task-link-', ''))
  }

  async close() {
    await this.dialog.locator('.p-dialog-close-button').click()
    await this.dialog.waitFor({ state: 'hidden' })
  }
}

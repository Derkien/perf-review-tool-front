import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Настройки цикла»: значки заданий на схеме ревью (SVG workflow)
 * и настройки группы reassessment.
 */
export class CycleSettingsPage extends AdminPage {
  readonly reassessmentSettings: Locator

  constructor(page: Page) {
    super(page)
    this.reassessmentSettings = page.getByTestId('reassessment-settings')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Настройки цикла').click()
  }

  assignmentBadge(): Locator {
    return this.page.getByTestId('wf-assignment-badge').first()
  }

  assignmentLine(): Locator {
    return this.page.getByTestId('wf-assignment-line')
  }
}

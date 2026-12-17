import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Настройки цикла»: настройки группы reassessment. Схема ревью переехала
 * в раздел «Стейт-машины» (StateMachinesPage, entity-state-transitions-journal) —
 * на вкладке осталась ссылка cycle-state-machine-link.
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
}

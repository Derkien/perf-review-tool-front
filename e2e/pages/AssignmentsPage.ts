import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/** Вкладка «Задания»: реестр всех заданий с фильтром статуса и отменой из строки. */
export class AssignmentsPage extends AdminPage {
  readonly table: Locator
  readonly guide: Locator

  constructor(page: Page) {
    super(page)
    this.table = page.getByTestId('assignments-table')
    this.guide = page.getByTestId('assignment-guide')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Задания').click()
    await this.table.waitFor()
  }

  /** Фильтр статуса скоупится на вкладку: filter-status есть и в «Логе рассылки». */
  async selectStatus(name: string) {
    await this.panel('Задания').getByTestId('filter-status').click()
    await this.page.getByRole('option', { name }).click()
  }

  rowCancel(): Locator {
    return this.page.locator('[data-testid="row-cancel"]').first()
  }

  /** Кнопки принудительного закрытия по строкам сотрудника — по одной на
   *  незакрытую схему (change assessment-launch-linkage: действие строки
   *  реестра вместо кнопок в карточке запуска). */
  forceCloseBtns(subject: string): Locator {
    return this.table.getByRole('row').filter({ hasText: subject })
      .getByTestId('row-force-close')
  }
}

import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Переоценка компетенций»: конвейер запуска (фильтры → предпросмотр →
 * модалка → сводка → список запусков), принудительное закрытие схем с пробелами,
 * отмена запуска.
 */
export class ReassessmentPage extends AdminPage {
  readonly previewBlock: Locator
  readonly launchSummary: Locator

  constructor(page: Page) {
    super(page)
    this.previewBlock = page.getByTestId('preview-block')
    this.launchSummary = page.getByTestId('launch-summary')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Переоценка компетенций').click()
  }

  async selectGroup(name: string) {
    await this.page.getByTestId('filter-group').click()
    await this.page.getByRole('option', { name }).click()
  }

  /** Выбрать сотрудника в фильтре «Сотрудники (пересечение фильтров)» — по ФИО. */
  async selectEmployee(name: string) {
    await this.page.getByTestId('filter-employees').click()
    await this.page.getByRole('option', { name }).click()
    await this.page.keyboard.press('Escape')
  }

  async preview() {
    await this.page.getByTestId('btn-preview').click()
    await this.previewBlock.waitFor()
  }

  /** Открыть модалку запуска (подтверждение жмёт спек — текст модалки ассертится). */
  async openLaunch() {
    await this.page.getByTestId('btn-launch').click()
    await this.dialog().waitFor()
  }

  async confirmLaunch() {
    await this.dialog().getByRole('button', { name: 'Запустить' }).click()
  }

  /** Раскрыть запуск в списке (последний — сверху). */
  async expandFirstLaunch() {
    await this.page.locator('.launch-head').first().click()
  }

  /** Кнопки «закрыть принудительно» на каждую незакрытую схему с пробелами. */
  forceCloseBtns(): Locator {
    return this.page.getByTestId('btn-force-close')
  }

  /** Открыть модалку принудительного закрытия очередной схемы. */
  async openForceClose() {
    await this.forceCloseBtns().first().click()
    await this.dialog().waitFor()
  }

  async confirmForceClose() {
    await this.dialog().getByRole('button', { name: 'Закрыть принудительно' }).click()
  }

  async openCancelLaunch() {
    await this.page.getByTestId('btn-cancel-launch').first().click()
    await this.dialog().waitFor()
  }

  async confirmCancelLaunch() {
    await this.dialog().getByRole('button', { name: 'Отменить' }).click()
  }
}

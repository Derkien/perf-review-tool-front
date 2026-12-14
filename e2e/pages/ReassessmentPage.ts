import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Переоценка компетенций»: конвейер запуска (фильтры → предпросмотр →
 * модалка → сводка → список запусков), принудительное закрытие схем с пробелами,
 * отмена запуска. Список запусков (change assessment-launch-linkage) — таблица
 * с переключателем типа; раскрытый запуск показывает свои сессии и задания.
 */
export class ReassessmentPage extends AdminPage {
  readonly previewBlock: Locator
  readonly launchSummary: Locator
  readonly launchesTable: Locator
  readonly launchSessions: Locator
  readonly emptyLaunches: Locator

  constructor(page: Page) {
    super(page)
    this.previewBlock = page.getByTestId('preview-block')
    this.launchSummary = page.getByTestId('launch-summary')
    this.launchesTable = page.getByTestId('launches-table')
    // вложенная таблица сессий раскрытого запуска (тесты держат раскрытым один запуск)
    this.launchSessions = page.getByTestId('launch-sessions')
    this.emptyLaunches = page.getByTestId('empty-launches')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Переоценка компетенций').click()
  }

  /** Список запусков по ссылке на один запуск (из реестра сессий, из карточки):
   *  тип списка — как у запуска, запуск раскрыт. */
  async openLinkedLaunch(launchId: number) {
    await this.gotoSection(`/admin/reassessment?launch=${launchId}`)
    await this.launchesTable.waitFor()
  }

  /** Строка запуска по номеру: подпись «Запуск #N» — отдельным элементом (первая
   *  ячейка строки — экспандер; текст соседних ячеек — «1», «выполнено…» — склеивается
   *  с подписью без пробела, граница слова по строке не работает). */
  launchRow(launchId: number): Locator {
    return this.launchesTable.getByRole('row')
      .filter({ has: this.page.getByText(`Запуск #${launchId}`, { exact: true }) })
      .first()
  }

  /** Переключить тип запусков («Переоценка компетенций» / «Оценка коллег»). */
  async selectKind(label: string) {
    await this.page.getByTestId('launch-kind-filter').click()
    await this.page.getByRole('option', { name: label }).click()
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

  /** Раскрыть последний запуск в списке (сверху); уже раскрытый не сворачивать —
   *  новый запуск после запуска раскрыт сам. */
  async expandFirstLaunch() {
    const toggle = this.launchesTable.locator('.p-datatable-row-toggle-button').first()
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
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

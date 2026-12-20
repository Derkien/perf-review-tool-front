import { expect, Locator, Page } from '@playwright/test'
import { ReassessmentPage } from './ReassessmentPage'

/**
 * Мастер запуска — шаг 2 «Черновик запуска» (заказчик 16.12): срок выполнения —
 * labelled-поле в шапке, строки настраиваются на месте — исключить/вернуть
 * (иконки), убрать из черновика, добавить сотрудников модалкой (по оргструктуре,
 * группе, ФИО), сменить действующего ответственного у типа сессии. Черновик
 * автосохраняется на сервере; ссылки из черновика — в соседней вкладке.
 * Наследует помощники шага 1 из ReassessmentPage.
 */
export class LaunchWizardPage extends ReassessmentPage {
  /** Срок выполнения — labelled-поле в шапке черновика (до таблицы). */
  readonly deadline: Locator
  /** Состояние автосохранения черновика («Сохранение…» / «Сохранено в HH:MM» / «Не сохранено»). */
  readonly saveState: Locator
  /** Тропа страницы каркаса: «Perf Review › Запуски › Черновик #N» (последняя крошка — подпись мастера). */
  readonly crumbDraft: Locator
  /** Модалка добавления сотрудников. */
  readonly addDialog: Locator

  constructor(page: Page) {
    super(page)
    // testid — на корне DatePicker; ввод — во вложенном input
    this.deadline = this.scope.getByTestId('filter-due').locator('input')
    this.saveState = this.scope.getByTestId('draft-save-state')
    this.crumbDraft = page.getByTestId('breadcrumbs')
    this.addDialog = this.page.getByTestId('add-dialog')
  }

  /** Открыть модалку добавления сотрудников (иконка в строке фильтров черновика). */
  async openAddDialog() {
    await this.scope.getByTestId('draft-add').click()
    await this.addDialog.waitFor()
  }

  /** Строка кандидата в модалке — по ячейке «Сотрудник» (в других колонках ФИО не звучит). */
  addDialogRow(fullName: string): Locator {
    return this.addDialog.getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: fullName, exact: false }) }).first()
  }

  /** Добавить кандидата из модалки: строка сразу уходит в черновик и исчезает из модалки. */
  async addEmployee(fullName: string) {
    const row = this.addDialogRow(fullName)
    await row.getByRole('button', { name: 'Добавить', exact: true }).click()
    await expect(row).toHaveCount(0)
  }

  /** Закрыть модалку («Готово»). */
  async closeAddDialog() {
    await this.addDialog.getByTestId('add-dialog-done').click()
    await this.addDialog.waitFor({ state: 'hidden' })
  }

  /** Селект действующего у типа сессии сотрудника. */
  responsibleSelect(employeeId: number, typeCode: string): Locator {
    return this.scope.getByTestId(`draft-responsible-${employeeId}-${typeCode}`)
  }

  /** Сменить действующего: optionName не задан — последний вариант (не дефолт);
   *  возвращает ФИО выбранного. */
  async pickResponsible(employeeId: number, typeCode: string, optionName?: string): Promise<string> {
    await this.responsibleSelect(employeeId, typeCode).click()
    const options = this.page.getByRole('option')
    const target = optionName
      ? options.filter({ hasText: optionName }).first()
      : options.last()
    const name = ((await target.textContent()) || '').trim()
    await target.click()
    return name
  }

  /** Дедлайн из шапки — в поле датой ISO. Календарь открывается на фокусе поля и
   *  остаётся открытым после Tab и Enter (проверено на live) — закрывает Escape;
   *  открытая панель накрывает «Запустить», клик по кнопке не доходит. */
  async setDeadline(iso: string) {
    await this.deadline.fill(iso)
    await this.deadline.press('Escape')
    await expect(this.page.locator('.p-datepicker-panel')).toHaveCount(0)
  }

  /** Возобновление черновика по адресу — сюда ведут «Продолжить» в списке и «Повторить». */
  async openDraft(draftId: number) {
    await this.gotoSection(`/admin/reassessment/new?draft=${draftId}`)
    await this.scope.getByTestId('wizard-step-2').waitFor()
  }

  /** «Показать» у существующего черновика пересобирает состав — подтверждение
   *  («Настройки строк будут сброшены»), ОК открывает шаг 2 заново. */
  async rebuild() {
    await this.scope.getByTestId('btn-show').click()
    await this.dialog().waitFor()
    await this.dialog().getByRole('button', { name: 'Пересобрать', exact: true }).click()
    await this.scope.getByTestId('wizard-step-2').waitFor()
  }

  /** POST создания черновика (первая правка с содержимым); возвращает id черновика. */
  async draftCreated(): Promise<number> {
    const res = await this.page.waitForResponse((r) =>
      r.url().includes('/competency-reassessment/draft') && r.request().method() === 'POST')
    return (await res.json() as { id: number }).id
  }

  /** PUT обновления черновика — правка, случившаяся после создания, ушла на сервер. */
  async draftSaved(draftId: number): Promise<void> {
    await this.page.waitForResponse((r) =>
      r.url().includes(`/competency-reassessment/draft/${draftId}`) && r.request().method() === 'PUT')
  }
}

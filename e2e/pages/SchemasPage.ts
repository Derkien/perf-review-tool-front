import { Download, Locator } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Матрицы компетенций»: реестр типов, импорт схемы с дифф-предпросмотром,
 * черновики и активация версий. Переиспользуется четырьмя спеками — единственное
 * место, где живут локаторы импорта и версий.
 */
export class SchemasPage extends AdminPage {
  readonly root: Locator
  readonly typesTable: Locator
  readonly assessorsDialog: Locator

  constructor(page: import('@playwright/test').Page) {
    super(page)
    this.root = page.getByTestId('competency-schemas')
    this.typesTable = page.getByTestId('types-table')
    this.assessorsDialog = page.getByTestId('assessors-dialog')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Матрицы компетенций').click()
    await this.root.waitFor()
  }

  /** «Скачать шаблон» — ждём скачивание и клик в одном шаге (гонка). */
  async downloadTemplate(): Promise<Download> {
    const [download] = await Promise.all([
      this.page.waitForEvent('download'),
      this.page.getByRole('button', { name: 'Скачать шаблон' }).click(),
    ])
    return download
  }

  /** Выбрать файл и открыть предпросмотр (диалог остаётся в спеке для ассертов). */
  async importSchema(file: string) {
    await this.panel('Матрицы компетенций').locator('input[type="file"]').setInputFiles(file)
    await this.page.getByRole('button', { name: 'Загрузить схему' }).click()
    await this.dialog().waitFor()
  }

  /** Повторный прогон: контент совпадает с активной версией. */
  async isUnchanged(): Promise<boolean> {
    return (await this.dialog().getByText('без изменений — версия не поднимется').count()) > 0
  }

  /** Override администратора на «без изменений». */
  async forceUpload() {
    await this.dialog().locator('#force-upload').check()
  }

  /** Номер будущего черновика из текста предпросмотра («черновик vN»). */
  async draftVersion(): Promise<number> {
    const summary = await this.dialog().getByText(/черновик v(\d+)/).first().textContent()
    return Number(summary!.match(/v(\d+)/)![1])
  }

  /** Применить импорт и дождаться тоста об успехе. */
  async apply() {
    await this.dialog().getByRole('button', { name: 'Применить (создать черновики)' }).click()
    await this.page.getByText('созданы черновики').waitFor()
  }

  /** Отмена предпросмотра (rerun-ветки). */
  async cancel() {
    await this.dialog().getByRole('button', { name: 'Отмена' }).click()
  }

  /** Строка группы (type_code + specialty), например 'backend' или 'product'. */
  groupRow(name: string): Locator {
    return this.page.getByRole('row').filter({ hasText: name }).first()
  }

  async expandGroup(row: Locator) {
    await row.locator('.p-datatable-row-toggle-button').click()
  }

  /** Строка черновика в раскрытой таблице версий. */
  draftRow(): Locator {
    return this.versionRow('черновик')
  }

  /** Строка версии по статусу в раскрытой таблице версий ('готова', 'устаревшая', …). */
  versionRow(statusText: string): Locator {
    return this.page.locator('.versions-table').getByRole('row').filter({ hasText: statusText }).first()
  }

  /** Назначить первого сотрудника ответственным по типу версии. Диалог
   *  «Ответственные» после назначения остаётся открытым (результат виден сразу,
   *  заказчик 11.12) — закрывает сценарий. */
  async assignFirstAssessor(row: Locator) {
    await row.getByTestId('version-assessors').click()
    const registry = this.page.getByTestId('assessors-dialog')
    await registry.getByTestId('assessors-pick').click()
    // функц. руководитель: не сам субъект сценариев (Бэкендов) — иначе гейт запуска
    // «единственный ответственный — сам сотрудник» закроет ему сессию
    await this.page.getByRole('option', { name: 'Гриценко Ольга' }).click()
    await this.page.keyboard.press('Escape')
    const assigning = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('/assessors'))
    await registry.getByTestId('assessors-assign').click()
    await assigning
    await this.page.keyboard.press('Escape')
    await registry.waitFor({ state: 'hidden' })
  }

  /** Открыть подтверждение активации; подтверждение жмёт спек.
   *  ЖЦ по спеке change 4: новая версия активируется только из «готова» — черновик
   *  сначала проходит «Ответственные» (реестр обязателен) и «Готова к активации».
   *  Строка ищется по номеру версии: подпись статуса по пути меняется. */
  async openActivate(row: Locator) {
    if (!(await row.getByRole('button', { name: 'Активировать' }).count())) {
      const version = (await row.locator('td').first().innerText()).trim()
      const byVersion = this.page.locator('.versions-table tr')
        .filter({ hasText: new RegExp(`^\\s*${version}(?!\\d)`) })
      await this.assignFirstAssessor(byVersion)
      await byVersion.getByTestId('version-assessors').click()
      await this.page.getByTestId('mark-ready').click()
      await this.page.getByTestId('assessors-dialog').waitFor({ state: 'hidden' })
      await byVersion.getByRole('button', { name: 'Активировать' }).click()
      await this.dialog().waitFor()
      return
    }
    await row.getByRole('button', { name: 'Активировать' }).click()
    await this.dialog().waitFor()
  }

  async confirmActivate() {
    await this.dialog().getByRole('button', { name: 'Активировать' }).click()
  }

  /** «Скачать текущую схему» из строки группы — активная версия в формате импорта. */
  async downloadActive(row: Locator): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await row.getByRole('button', { name: 'Скачать текущую схему' }).click()
    return download
  }

  // — реестр типов (change competency-type-registry) —

  async hasType(code: string): Promise<boolean> {
    return (await this.typesTable.getByRole('row').filter({ hasText: code }).count()) > 0
  }

  async createType(code: string, title: string) {
    await this.page.getByTestId('type-create-btn').click()
    await this.page.getByTestId('type-code-input').fill(code)
    await this.page.getByTestId('type-title-input').fill(title)
    await this.page.getByTestId('type-submit').click()
    await this.typesTable.getByRole('row').filter({ hasText: code }).waitFor()
  }

  /** Единственная версия группы (без черновиков) — для rerun-проверок. */
  versionRows(): Locator {
    return this.page.locator('.versions-table').locator('tbody').getByRole('row')
  }

  // — реестр ответственных версии (change assessment-session-responsibles) —

  /** Открыть реестр ответственных у строки версии. */
  async openAssessorsRegistry(row: Locator) {
    await row.getByTestId('version-assessors').click()
    await this.assessorsDialog.waitFor()
  }

  /** Строка ответственного в реестре — по ФИО. */
  assessorRow(name: string): Locator {
    return this.assessorsDialog.getByRole('row').filter({ hasText: name }).first()
  }

  /** Назначить сотрудника ответственным версии. Диалог после назначения остаётся
   *  открытым (результат виден сразу) — закрывает сценарий. */
  async assignAssessor(name: string) {
    await this.assessorsDialog.getByTestId('assessors-pick').click()
    await this.page.getByRole('option', { name }).click()
    await this.page.keyboard.press('Escape')
    const assigning = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('/assessors'))
    await this.assessorsDialog.getByTestId('assessors-assign').click()
    await assigning
    await this.page.keyboard.press('Escape')
    await this.assessorsDialog.waitFor({ state: 'hidden' })
  }

  /** Убрать ответственного из реестра — модалка с ФИО, подтверждение. */
  async removeAssessor(name: string) {
    await this.assessorRow(name).getByRole('button', { name: 'Убрать' }).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: 'Убрать из оценщиков' })
    await confirm.waitFor()
    await confirm.getByRole('button', { name: 'Убрать' }).click()
    await confirm.waitFor({ state: 'hidden' })
  }
}

import { expect, Download, Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Матрицы компетенций»: общая таблица версий (роль — заголовок группы
 * строк), импорт схемы с дифф-предпросмотром, черновики и активация версий, реестр
 * типов. Переиспользуется пятью спеками — единственное место, где живут локаторы
 * импорта и версий.
 */
export class SchemasPage extends AdminPage {
  readonly root: Locator
  readonly typesTable: Locator
  readonly assessorsDialog: Locator
  readonly table: Locator

  constructor(page: Page) {
    super(page)
    this.root = page.getByTestId('competency-schemas')
    this.typesTable = page.getByTestId('types-table')
    this.assessorsDialog = page.getByTestId('assessors-dialog')
    this.table = page.getByTestId('schemas-table')
  }

  async open() {
    await this.gotoSection('/admin')
    await this.tab('Матрицы компетенций').click()
    await this.root.waitFor()
    await this.table.waitFor()
  }

  /** «Шаблон схемы» — ждём скачивание и клик в одном шаге (гонка). */
  async downloadTemplate(): Promise<Download> {
    const [download] = await Promise.all([
      this.page.waitForEvent('download'),
      this.page.getByTestId('schema-template').click(),
    ])
    return download
  }

  /** Выбрать файл — предпросмотр (или окно ошибок разбора) открывается сам; диалог
   *  остаётся в спеке для ассертов. Прежний диалог может ещё уходить анимацией —
   *  ждём, пока в DOM останутся только живые диалоги (иначе строгий режим). */
  async importSchema(file: string) {
    await this.panel('Матрицы компетенций').locator('input[type="file"]').setInputFiles(file)
    await this.page.locator('[role="dialog"]:not(.p-dialog-leave-active)').last().waitFor()
    await expect(this.page.locator('.p-dialog-leave-active')).toHaveCount(0)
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

  /** Строки версий общей таблицы — без заголовков групп. */
  versionRows(): Locator {
    return this.table.locator('tbody > tr:not(.p-datatable-row-group-header)')
  }

  /** Заголовок группы (роль) — например 'backend' или 'Backend-разработчик'. */
  groupHeader(name: string): Locator {
    return this.table.locator('tr.p-datatable-row-group-header').filter({ hasText: name }).first()
  }

  /** Строки версий одной группы — от её заголовка до заголовка следующей роли: у
   *  строк группы столько же заголовков перед собой, сколько перед заголовком самой
   *  группы (заголовок следующей группы подходит под то же число — исключён).
   *  Заголовок ждём: в пустой ещё таблице (после перехода) счёт заголовков «до
   *  группы» — ноль, и xpath уводил на первую группу. */
  async versionsOfRow(group: Locator): Promise<Locator> {
    await group.waitFor({ state: 'attached' })
    const headers = 'preceding-sibling::tr[contains(@class,"p-datatable-row-group-header")]'
    const before = await group.locator(`xpath=${headers}`).count()
    return this.table.locator(`xpath=descendant::tbody/tr[not(contains(@class,"p-datatable-row-group-header"))`
      + ` and count(${headers}) = ${before + 1}]`)
  }

  /** Строка группы (тип — тегом, роль — текстом): например 'backend' или 'product'. */
  groupRow(name: string): Locator {
    return this.groupHeader(name)
  }

  versionsOf(name: string): Promise<Locator> {
    return this.versionsOfRow(this.groupRow(name))
  }

  /** Заголовок группы, в которой стоит строка версии, — ближайший перед ней. */
  headerAbove(row: Locator): Locator {
    return row.locator('xpath=preceding-sibling::tr[contains(@class,"p-datatable-row-group-header")][1]')
  }

  /** Строка версии по статусу ('готова', 'устаревшая', …) — в группе роли;
   *  без группы — первая такая в таблице. */
  async versionRow(statusText: string, group?: string): Promise<Locator> {
    const rows = group ? await this.versionsOf(group) : this.versionRows()
    return rows.filter({ hasText: statusText }).first()
  }

  /** Строка черновика в группе роли. */
  draftRow(group?: string): Promise<Locator> {
    return this.versionRow('черновик', group)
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
    // строку ждём: count() не ждёт, в пустой ещё таблице черновик приняли бы
    // за версию с кнопкой (или наоборот)
    await row.first().waitFor({ state: 'attached' })
    if (!(await row.getByRole('button', { name: 'Активировать' }).count())) {
      // строка той же версии — в её группе (в таблице все роли): подпись статуса по
      // пути меняется, номер версии — нет
      const version = (await row.locator('td').first().innerText()).trim()
      const byVersion = (await this.versionsOfRow(this.headerAbove(row)))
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

import { expect, Download, Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * «Матрицы компетенций» (заказчик 16.12): реестр — таблица матриц (роль × тип)
 * с базовой информацией и импортом схемы; разбор — в карточке матрицы
 * (/admin/schemas/:id): версии пары, пункты, реестр ответственных, ЖЦ.
 * «Типы компетенций» — отдельный раздел /admin/types. Переиспользуется
 * шестью спеками — единственное место, где живут локаторы импорта, реестра
 * и версий карточки.
 */
export class SchemasPage extends AdminPage {
  readonly root: Locator
  readonly table: Locator
  readonly card: Locator
  readonly versionsTable: Locator
  readonly assessorsDialog: Locator
  readonly typesTable: Locator

  constructor(page: Page) {
    super(page)
    this.root = page.getByTestId('competency-schemas')
    this.table = page.getByTestId('schemas-table')
    this.card = page.getByTestId('matrix-card')
    this.versionsTable = page.getByTestId('matrix-versions')
    this.assessorsDialog = page.getByTestId('assessors-dialog')
    this.typesTable = page.getByTestId('types-table')
  }

  async open() {
    await this.gotoSection('/admin/schemas')
    await this.root.waitFor()
    await this.table.waitFor()
  }

  // — реестр: строка матрицы, «Открыть», фильтры —

  /** Строки реестра (матрицы) — ячейку ответственного несут только они. */
  matrixRows(): Locator {
    return this.table.locator('tbody > tr').filter({ has: this.page.getByTestId('matrix-responsible') })
  }

  /** Строка матрицы по роли (и опционально типу — роль бывает у нескольких типов). */
  matrixRow(role: string, type?: string): Locator {
    let row = this.matrixRows().filter({ hasText: role })
    if (type) row = row.filter({ hasText: type })
    return row.first()
  }

  /** «Открыть» — карточка матрицы (/admin/schemas/:id). */
  async openCard(role: string, type?: string) {
    await this.matrixRow(role, type).getByRole('button', { name: 'Открыть' }).click()
    await this.card.waitFor()
    await this.versionsTable.waitFor()
  }

  // — карточка: версии пары (активная первой), действия —

  /** Строки версий в карточке — со статусом. */
  versionRows(): Locator {
    return this.versionsTable.locator('tbody > tr')
      .filter({ has: this.page.getByTestId('schema-status') })
  }

  /** Строка версии по статусу ('готова', 'устаревшая', …) — активная первой. */
  async versionRow(statusText: string): Promise<Locator> {
    const rows = this.versionRows()
    await rows.first().waitFor({ state: 'attached' })
    return rows.filter({ hasText: statusText }).first()
  }

  /** Строка черновика в карточке. */
  draftRow(): Promise<Locator> {
    return this.versionRow('черновик')
  }

  /** Пункты версии — действием («Пункты»), не кликом по строке. */
  async openItems(row: Locator) {
    await row.getByTestId('version-items').click()
    await this.page.getByTestId('version-panel').waitFor()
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
      // строка той же версии — по номеру («v2»): подпись статуса по пути
      // меняется, номер версии — нет
      const version = (await row.locator('td').first().innerText()).trim()
      const byVersion = this.versionRows()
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

  /** «Скачать текущую схему» у активной версии — в формате импорта. */
  async downloadActive(row: Locator): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await row.getByRole('button', { name: 'Скачать текущую схему' }).click()
    return download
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

  // — импорт схемы (реестр; тот же блок — и в карточке) —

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

  /** Повторный прогон: в предпросмотре есть «без изменений» (микс пар). */
  async isUnchanged(): Promise<boolean> {
    return (await this.dialog().getByText('без изменений — версия не поднимется').count()) > 0
  }

  /** Файл целиком совпал с активными версиями (приказ 22.12): черновик-дубль
   *  не создаётся — окно «менять нечего» (ImportIdenticalDialog, одно на систему). */
  async isIdentical(): Promise<boolean> {
    return (await this.page.getByTestId('import-identical-dialog').count()) > 0
  }

  /** Закрыть окно «менять нечего» — применять нечего, черновика не существует. */
  async closeIdentical() {
    await this.page.getByTestId('import-identical-close').click()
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

  // — реестр ответственных версии (change assessment-session-responsibles) —

  /** Открыть реестр ответственных у строки версии (в карточке). */
  async openAssessorsRegistry(row: Locator) {
    await row.getByTestId('version-assessors').click()
    await this.assessorsDialog.waitFor()
  }

  /** Строка ответственного в реестре — по ФИО. */
  assessorRow(name: string): Locator {
    return this.assessorsDialog.getByRole('row').filter({ hasText: name }).first()
  }

  /** Блок строки реестра «Сессий ждут решения: N» со ссылками на сессии
   *  (change competency-assessor-exception). */
  assessorAwaiting(employeeId: number): Locator {
    return this.assessorsDialog.getByTestId(`assessor-awaiting-${employeeId}`)
  }

  /** Вопрос продукта до запроса назначения: у исключённого остались нетронутые подтверждения —
   *  «Вернуть прежние подтверждения?» (change competency-assessor-reconfirmation). */
  get returningQuestion(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Вернуть прежние подтверждения?' })
  }

  /** Ответ на вопрос: «Оставить преемнику» + «Назначить» — уходит только назначение. */
  async keepConfirmations() {
    await this.returningQuestion.getByRole('button', { name: 'Оставить преемнику' }).click()
    await this.returningQuestion.getByRole('button', { name: 'Назначить' }).click()
  }

  /** Назначить сотрудника ответственным версии. Диалог после назначения остаётся
   *  открытым (результат виден сразу) — закрывает сценарий.
   *  Исключённого ранее, у которого остались нетронутые подтверждения, продукт о том
   *  спрашивает до запроса (превью воздействия): отвечаем «Оставить преемнику» — уходит только
   *  назначение. Возвращаемых сторон нет — вопрос не показывается, запрос уходит один. */
  async assignAssessor(name: string) {
    await this.assessorsDialog.getByTestId('assessors-pick').click()
    await this.page.getByRole('option', { name }).click()
    await this.page.keyboard.press('Escape')
    const assigning = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('/assessors'))
    await this.assessorsDialog.getByTestId('assessors-assign').click()
    await Promise.race([assigning, this.returningQuestion.waitFor()])
    if (await this.returningQuestion.isVisible()) await this.keepConfirmations()
    await assigning
    await this.page.keyboard.press('Escape')
    await this.assessorsDialog.waitFor({ state: 'hidden' })
  }

  /** Убрать ответственного из реестра — модалка с ФИО, подтверждение. Ответ удаления
   *  ждём вместе с подтверждением: окно закрывается раньше ответа сервера, а сценарий
   *  сразу читает сессию без автожидания (флейм полного прогона 16.12 на другой
   *  раскладке стека). */
  async removeAssessor(name: string) {
    await this.assessorRow(name).getByRole('button', { name: 'Убрать' }).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: 'Убрать из оценщиков' })
    await confirm.waitFor()
    const removing = this.page.waitForResponse(
      (r) => r.request().method() === 'DELETE' && r.url().includes('/assessors/'))
    await confirm.getByRole('button', { name: 'Убрать' }).click()
    await removing
    await confirm.waitFor({ state: 'hidden' })
  }

  /** Модалка снятия ответственного — по превью воздействия (change
   *  competency-assessor-reconfirmation): остаётся сценарию для ассертов и снимка. */
  removeConfirm(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Убрать из оценщиков' })
  }

  /** Открыть снятие без подтверждения — модалка воздействия (или «некому»). */
  async openRemove(name: string) {
    await this.assessorRow(name).getByRole('button', { name: 'Убрать' }).click()
    await this.page.locator('[role="dialog"]:not(.p-dialog-leave-active)')
      .filter({ hasText: /Убрать из оценщиков|Перекинуться некому/ }).waitFor()
  }

  /** Действие строки реестра «Вернуть подтверждения · N» — только когда есть что возвращать. */
  restoreAction(name: string): Locator {
    return this.assessorRow(name).getByTestId(/^assessor-restore-/)
  }

  /** Выбрать кандидата в списке назначения (без запроса: «Назначить» жмёт сценарий). */
  async pickAssessor(name: string) {
    await this.assessorsDialog.getByTestId('assessors-pick').click()
    await this.page.getByRole('option', { name }).click()
    await this.page.keyboard.press('Escape')
  }

  // — фильтры кандидатов, замена списка и видимость версии
  //  (change competency-wave-followups) —

  /** Карточка по адресу версии (/admin/schemas/:id) — сюда ведут ссылки перечня. */
  async openCardById(matrixId: number) {
    await this.gotoSection(`/admin/schemas/${matrixId}`)
    await this.card.waitFor()
    await this.versionsTable.waitFor()
  }

  /** Имена вариантов поля множественного выбора (назначение / состав списка);
   *  пустой список отвечает строкой «Нет данных» — это не вариант. */
  async pickOptions(testid: string): Promise<string[]> {
    await this.assessorsDialog.getByTestId(testid).click()
    const overlay = this.page.locator('.p-multiselect-overlay:visible')
    await overlay.waitFor()
    const names = (await overlay.getByRole('option').allTextContents())
      .map((t) => t.trim()).filter((t) => t && t !== 'Нет данных')
    await this.page.keyboard.press('Escape')
    await overlay.waitFor({ state: 'hidden' })
    return names
  }

  /** Отметить/снять вариант в поле (клик по имени) и закрыть список. */
  async togglePick(testid: string, name: string) {
    await this.assessorsDialog.getByTestId(testid).click()
    await this.page.getByRole('option', { name, exact: true }).click()
    await this.page.keyboard.press('Escape')
    await this.page.locator('.p-multiselect-overlay:visible').waitFor({ state: 'hidden' })
  }

  /** Фильтр кандидатов: роль | должность | отдел | команда — сужает варианты на месте. */
  async filterCandidates(kind: 'role' | 'position' | 'department' | 'team', label: string) {
    await this.assessorsDialog.getByTestId(`assessors-filter-${kind}`).click()
    await this.page.getByRole('option', { name: label, exact: true }).click()
  }

  async resetCandidateFilter() {
    await this.assessorsDialog.getByTestId('assessors-filter-reset').click()
  }

  /** Переключение «Заменить список» ↔ «Добавлять по одному». */
  async toggleReplaceMode() {
    await this.assessorsDialog.getByTestId('assessors-replace-mode').click()
  }

  /** «Сохранить список» → модалка с разницей → подтверждение; сценарий ассертит
   *  текст модалки до нажатия через replaceConfirm(). Возвращает ушедший запрос. */
  replaceConfirm(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Заменить список ответственных?' })
  }

  async confirmReplaceList(): Promise<{ url: string; body: { employee_ids: number[] } }> {
    const [request] = await Promise.all([
      this.page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/assessors/')),
      this.replaceConfirm().getByRole('button', { name: 'Сохранить список', exact: true }).click(),
    ])
    return { url: request.url(), body: request.postDataJSON() as { employee_ids: number[] } }
  }

  /** «Сохранить список» в поле замены (недоступен, когда состав не меняется). */
  replaceSave(): Locator {
    return this.assessorsDialog.getByTestId('assessors-replace-save')
  }

  /** Переключатель «Видна сотрудниками» строки версии; у активной и архивной — текст. */
  visibilityToggle(matrixId: number): Locator {
    return this.versionsTable.getByTestId(`version-visibility-${matrixId}`)
  }

  /** Переключить видимость: модалка → подтверждение (подпись жмёт сценарий);
   *  возвращает тело уходящего запроса. */
  async confirmVisibility(matrixId: number, okLabel: 'Показать сотрудникам' | 'Скрыть у сотрудников'):
      Promise<{ is_visible: boolean }> {
    await this.visibilityToggle(matrixId).locator('input').click()
    const confirm = this.dialog()
    await confirm.waitFor()
    const [request] = await Promise.all([
      this.page.waitForRequest((r) => r.method() === 'POST'
        && r.url().includes(`/schemas/${matrixId}/visibility`)),
      confirm.getByRole('button', { name: okLabel, exact: true }).click(),
    ])
    return request.postDataJSON() as { is_visible: boolean }
  }

  // — типы компетенций: отдельный раздел /admin/types (заказчик 16.12) —

  async openTypes() {
    await this.gotoSection('/admin/types')
    await this.typesTable.waitFor()
  }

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
}

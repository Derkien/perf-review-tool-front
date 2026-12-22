import { expect, Locator, Page } from '@playwright/test'
import { login, pickReasonPreset } from '../helpers'

/**
 * Карточка сотрудника, вкладка «Компетенции»: версии схем, история сессий и
 * сравнение, радар по категориям с детализацией, форма разметки. Общий экран
 * трёх спеков (schemas / norms / type-registry) и плашки сессии (session-flow).
 */
export class EmployeeCardPage {
  readonly page: Page
  readonly versionBadge: Locator
  readonly versionSelect: Locator
  readonly historyTable: Locator
  readonly radarCanvas: Locator
  readonly catChips: Locator
  readonly catDetail: Locator
  readonly normGradeToggle: Locator
  readonly startAssessmentBtn: Locator
  readonly markRows: Locator
  readonly dateInput: Locator
  readonly sessionCard: Locator
  readonly sessionStatus: Locator
  readonly continueBtn: Locator
  readonly finishBtn: Locator
  readonly approveBtn: Locator
  readonly returnBtn: Locator
  readonly extendDeadlineBtn: Locator
  readonly responsiblesBtn: Locator
  readonly replaceResponsibleBtn: Locator
  readonly atRiskTag: Locator
  // решение по исполнителю без права роли (change competency-assessor-exception)
  readonly decisionBlock: Locator
  readonly permissionBanner: Locator
  /** «Заменить во всех местах» — «Обзор» карточки, администратору (change external-hr-events) */
  readonly replaceBtn: Locator

  constructor(page: Page) {
    this.page = page
    this.versionBadge = page.getByTestId('schema-version-badge')
    this.versionSelect = page.getByTestId('version-select')
    this.historyTable = page.locator('.history-table')
    this.radarCanvas = page.locator('.comp-radar canvas').first()
    this.catChips = page.locator('.cat-chip')
    this.catDetail = page.getByTestId('cat-detail')
    this.normGradeToggle = page.getByTestId('norm-grade-toggle')
    this.startAssessmentBtn = page.getByTestId('start-assessment-btn')
    this.markRows = page.locator('.mark-row')
    this.dateInput = page.locator('input[type="date"]')
    this.sessionCard = page.getByTestId('session-card')
    this.sessionStatus = page.getByTestId('session-status-tag')
    this.continueBtn = page.getByTestId('open-mark-form-btn')
    this.finishBtn = page.getByTestId('confirm-side-btn')
    this.approveBtn = page.getByTestId('approve-session-btn')
    this.returnBtn = page.getByTestId('return-side-btn')
    this.extendDeadlineBtn = page.getByTestId('extend-deadline-btn')
    this.responsiblesBtn = page.getByTestId('session-responsibles-btn')
    this.replaceResponsibleBtn = page.getByTestId('replace-responsible-btn')
    this.atRiskTag = page.getByTestId('session-at-risk')
    this.decisionBlock = page.getByTestId('decision-block')
    this.permissionBanner = page.getByTestId('permission-banner')
    this.replaceBtn = page.getByTestId('employee-replace')
    this.completenessDialog = page.getByTestId('completeness-dialog')
    this.markForm = page.getByTestId('mark-form')
  }

  /** Строка решения по стороне («Оставить на этой сессии…» / «Заменить…»). */
  decisionRow(typeCode: string): Locator {
    return this.page.getByTestId(`decision-row-${typeCode}`)
  }

  keepOnSessionBtn(typeCode: string): Locator {
    return this.page.getByTestId(`keep-on-session-btn-${typeCode}`)
  }

  /** Пометка «без права роли — на эту сессию» у исполнителя стороны. */
  permissionMark(typeCode: string): Locator {
    return this.page.getByTestId(`permission-mark-${typeCode}`)
  }

  revokePermissionBtn(typeCode: string): Locator {
    return this.page.getByTestId(`revoke-permission-btn-${typeCode}`)
  }

  /** Состав стороны оценки на плашке (действующий и запасные) — блок типа схемы. */
  mgrGroup(typeCode: string): Locator {
    return this.page.getByTestId(`manager-group-${typeCode}`)
  }

  /** «Ответственные…» на плашке — общая с реестром модалка. */
  async openResponsibles() {
    await this.responsiblesBtn.click()
    await this.page.getByTestId('responsibles-dialog').waitFor()
  }

  /** «продлён: N раз» на плашке активной сессии (change assessment-session-deadline-extension) */
  sessionExtended(sessionId: number): Locator {
    return this.sessionCard.getByTestId(`session-extended-${sessionId}`)
  }

  /** Вкладка компетенций напрямую (маршрут /staff/:id/comp) — плашка сессии. */
  async openComp(employeeId: number) {
    await this.page.goto(`/#/staff/${employeeId}/comp`)
    await this.sessionCard.waitFor()
  }

  /** Открыть карточку под другой ролью. login() кладёт токен init-скриптом —
   *  он срабатывает только при реальной загрузке документа; hash-переход на тот же
   *  адрес документ не перезагружает (в спеке роли сменяются на одной странице). */
  async openCompAs(user: { email: string; role: string }, employeeId: number) {
    await login(this.page, user)
    await this.page.goto('about:blank')
    await this.openComp(employeeId)
  }

  /** «Обзор» → «Заменить во всех местах»: окно превью мест и последствий процедуры
   *  по сотруднику (change external-hr-events). */
  async openReplace(employeeId: number) {
    await this.page.goto(`/#/staff/${employeeId}`)
    await this.replaceBtn.click()
    await this.page.getByTestId('replace-dialog').waitFor()
  }

  /** Вкладка типа схемы — заголовок из реестра типов («Харды» / «Софты»). */
  async selectType(title: string) {
    await this.page.getByTestId('type-tabs').getByRole('button', { name: title }).click()
  }

  /** Чип этапа стороны в плашке (self / manager × тип схемы). */
  selfStage(typeCode: string): Locator {
    return this.page.getByTestId(`self-stage-${typeCode}`)
  }
  managerStage(typeCode: string): Locator {
    return this.page.getByTestId(`manager-stage-${typeCode}`)
  }

  /** «Продолжить» → форма; комментарий к этапу (обязателен к завершению стороны)
   *  → сохранить черновик предзаполненных строк → тост. Комментарий — отдельный
   *  на каждый тип, поэтому вызов — на каждой вкладке типа своей стороны. */
  async saveDraftPrefilled(comment = 'E2E: комментарий к этапу') {
    await this.openMarkForm()
    await this.page.getByTestId('side-comment').fill(comment)
    await this.saveMarks()
    await this.page.getByText(/Черновик сохранён \(\d+ пунктов, комментарий\)/).waitFor()
  }

  readonly completenessDialog: Locator
  readonly markForm: Locator

  /** Клик по счётчику этапа — модальное окно полноты (отмечено / не отмечено). */
  async openCompleteness(stage: Locator) {
    await stage.click()
    await this.completenessDialog.waitFor()
  }

  /** «Вернуть на доработку»: по умолчанию отмечены все подтверждённые стороны —
   *  оставляем те, чья подпись проходит фильтр, и пишем общий комментарий. */
  async returnOnRework(keep: RegExp, comment: string) {
    await this.returnBtn.click()
    const dialog = this.page.getByTestId('return-dialog')
    await dialog.waitFor()
    const sides = dialog.locator('[data-testid^="return-side-"]')
    for (let i = 0; i < await sides.count(); i++) {
      const side = sides.nth(i)
      if (!keep.test((await side.textContent()) || '')) await side.click()
    }
    await dialog.locator('textarea').fill(comment)
    await dialog.getByTestId('return-confirm').click()
  }

  async open(employeeId: number) {
    await this.page.goto(`/#/staff/${employeeId}`)
    await this.page.getByRole('tab', { name: 'Компетенции' }).click()
  }

  /** Выбрать версию в селекторе (например 'v1 — архивная'). */
  async selectVersion(label: string | RegExp) {
    await this.versionSelect.click()
    await this.page.getByRole('option', { name: label }).click()
  }

  historyRow(text: string | RegExp): Locator {
    return this.historyTable.getByRole('row').filter({ hasText: text })
  }

  /** Сравнение — иконкой в «Действиях» (строка кнопкой не является): выбор — aria-pressed. */
  async compare(row: Locator) {
    const btn = row.first().locator('[data-testid^="session-compare-"]')
    await btn.click()
    await expect(btn).toHaveAttribute('aria-pressed', 'true')
  }

  /** Клик по зоне подписи оси радара: подписи silent, фронт выбирает ось углом клика. */
  async clickAxis() {
    const box = (await this.radarCanvas.boundingBox())!
    const rMax = Math.min(box.width, box.height) * 0.55 / 2 // радиус (55% при широком холсте)
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - rMax * 1.05)
  }

  // — история: итог, скрытые сессии (change competency-wave-followups) —

  /** Строка истории ровно этой сессии: номер — первым в строке («#12» не ловит «#123»). */
  historyRowExact(sessionId: number): Locator {
    return this.historyTable.getByRole('row')
      .filter({ hasText: new RegExp(`^\\s*#${sessionId}\\s`) }).first()
  }

  /** Итог соответствия в строке истории — по сторонам; без результата — прочерк. */
  sessionResult(sessionId: number): Locator {
    return this.page.getByTestId(`session-result-${sessionId}`)
  }

  /** Скрыть сессию: у администратора два окна — выбор режима («Скрыть (soft)»,
   *  «Дальше — причина») и ReasonDialog с пресетом session-delete-reason (Ф6);
   *  delete-запрос ждём вместе с подтверждением. Возвращает reason уходящего запроса. */
  async hideSession(sessionId: number, preset = 'Тестовые данные'): Promise<string> {
    await this.historyRowExact(sessionId).getByTestId('session-delete').click()
    const mode = this.page.getByRole('dialog').filter({ hasText: `Удалить сессию #${sessionId}` })
    await mode.waitFor()
    // выбор режима — вариант подтверждения; окно причины открывает его кнопка «Дальше»
    await mode.getByText('Скрыть (soft)').click()
    await mode.getByRole('button', { name: 'Дальше — причина' }).click()
    const reasonDlg = this.page.getByTestId('session-delete-reason-dialog')
    await reasonDlg.waitFor()
    const deleting = this.page.waitForRequest((r) => r.method() === 'DELETE'
      && r.url().includes(`/assessment-sessions/${sessionId}`))
    await pickReasonPreset(this.page, preset)
    await reasonDlg.getByRole('button', { name: 'Скрыть', exact: true }).click()
    return ((await deleting).postDataJSON() as { reason: string }).reason
  }

  /** Переключатель «Показать скрытые» (администратор с правом удаления сессий):
   *  история перечитывается со скрытыми. */
  async setShowHidden() {
    const reading = this.page.waitForResponse((r) => r.url().includes('/assessment-sessions')
      && r.url().includes('include_hidden=true'))
    await this.page.getByTestId('history-show-hidden').locator('input').click()
    await reading
  }

  hiddenTag(sessionId: number): Locator {
    return this.historyRowExact(sessionId).getByTestId('session-hidden-tag')
  }

  /** «Восстановить» у скрытой сессии: модалка называет сессию → restore-запрос. */
  async restoreSession(sessionId: number) {
    await this.historyRowExact(sessionId).getByTestId(`session-restore-${sessionId}`).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: `Восстановить сессию #${sessionId}?` })
    await confirm.waitFor()
    const restoring = this.page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().includes(`/assessment-sessions/${sessionId}/restore`))
    await confirm.getByRole('button', { name: 'Восстановить', exact: true }).click()
    await restoring
  }

  /** Сравнение двух сессий: ответ радара с сериями обеих сторон каждой пары
   *  (сессии уходят параметром compare_session_ids через «|»). */
  async comparePair(firstId: number, secondId: number): Promise<Record<string, unknown>> {
    await this.compare(this.historyRowExact(firstId))
    const both = decodeURIComponent(`${firstId}|${secondId}`)
    const series = this.page.waitForResponse((r) => r.url().includes('/radar')
      && decodeURIComponent(r.url()).includes(`compare_session_ids=${both}`))
    await this.compare(this.historyRowExact(secondId))
    return (await (await series).json()) as Record<string, unknown>
  }

  /** Запустить ассесмент, если кнопка есть (сессию создаёт «Приступить»).
   *  Мин-период: администратор обязан ввести причину исключения — иначе
   *  «Запустить» недоступна (24.11: причина вводится, а не подставляется). */
  async startAssessmentIfNeeded(reason = 'E2E: повторный запуск для проверки сценария') {
    if ((await this.startAssessmentBtn.count()) > 0) {
      await this.startAssessmentBtn.click()
      const dialog = this.page.getByTestId('start-assessment-dialog')
      await dialog.waitFor()
      // сведения о запуске (причина блокировки, утверждающий) подгружаются после
      // открытия диалога: ждём любой из признаков загрузки, иначе причина исключения
      // ещё не нарисовалась и «Запустить» остаётся disabled
      const confirm = this.page.getByRole('button', { name: 'Запустить' })
      await dialog.getByTestId('start-approver-select')
        .or(dialog.getByTestId('start-approver-admin')).first().waitFor()
      if (await confirm.isDisabled()) await dialog.getByTestId('start-reason').fill(reason)
      await confirm.click()
    }
  }

  /** Открыть форму разметки (черновик сессии; даты в форме нет — v2, кнопка
   *  «Продолжить» в плашке сессии — v3). */
  async openMarkForm() {
    await this.page.getByRole('button', { name: 'Продолжить' }).click()
    await this.markRows.first().waitFor()
  }

  /** Выбрать грейд в строке разметки: список своего оверлея — через aria-controls. */
  async setMarkGrade(rowIndex: number, grade: string) {
    const sel = this.markRows.nth(rowIndex).locator('.mark-select')
    await sel.click()
    const listId = await sel.locator('[aria-controls]').getAttribute('aria-controls')
    await this.page.locator(`#${listId} [role="option"]`).filter({ hasText: grade }).click()
    await this.page.keyboard.press('Escape')
  }

  async saveMarks() {
    await this.page.getByRole('button', { name: 'Сохранить черновик' }).click()
  }

  /** Открыть сессию из истории (иконка просмотра / строка). */
  async openSessionView() {
    // .act — экшн-иконка в таблице сессий (голый .pi-pencil ловит пункт меню «Моё ревью»)
    await this.page.locator('[data-testid="session-view"], .pi-pencil.act').first().click()
  }
}

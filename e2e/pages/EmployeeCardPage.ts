import { Locator, Page } from '@playwright/test'

/**
 * Карточка сотрудника, вкладка «Компетенции»: версии схем, история сессий и
 * сравнение, радар по категориям с детализацией, форма разметки. Общий экран
 * трёх спеков (schemas / norms / type-registry).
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

  /** Клик по строке сессии добавляет её на паутинку сравнения (галочка в строке). */
  async compare(row: Locator) {
    await row.first().click()
    await row.first().locator('i.pi-check-circle').waitFor()
  }

  /** Клик по зоне подписи оси радара: подписи silent, фронт выбирает ось углом клика. */
  async clickAxis() {
    const box = (await this.radarCanvas.boundingBox())!
    const rMax = Math.min(box.width, box.height) * 0.55 / 2 // радиус (55% при широком холсте)
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - rMax * 1.05)
  }

  /** Запустить ассесмент, если кнопка есть (сессию создаёт «Приступить»). */
  async startAssessmentIfNeeded() {
    if ((await this.startAssessmentBtn.count()) > 0) {
      await this.startAssessmentBtn.click()
      await this.page.getByRole('button', { name: 'Запустить' }).click()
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

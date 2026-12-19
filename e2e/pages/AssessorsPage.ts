import { Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Оценивающие» админки (/admin/assessors; change competency-wave-followups):
 * перечень назначений «сотрудник × версия × тип» со статусом назначения и числом
 * открытых сессий версии; фильтры — оценивающий, версия, статус; действие строки
 * ведёт в реестр версии на типе назначения, ссылка сессий — в реестр сессий.
 */
export class AssessorsPage extends AdminPage {
  readonly root: Locator
  readonly table: Locator

  constructor(page: Page) {
    super(page)
    this.root = page.getByTestId('assessors-tab')
    this.table = page.getByTestId('assessors-table')
  }

  async open() {
    await this.gotoSection('/admin/assessors')
    await this.table.waitFor()
  }

  rows(): Locator {
    return this.table.locator('tbody > tr')
  }

  /** Строка назначения «сотрудник × версия» — по ФИО и номеру версии. */
  row(employeeName: string, version: number): Locator {
    return this.rows().filter({ hasText: employeeName })
      .filter({ hasText: new RegExp(`\\bv${version}(?!\\d)`) }).first()
  }

  /** Плашка статуса назначения в строке. */
  status(employeeId: number, matrixId: number): Locator {
    return this.table.getByTestId(`assessor-status-${employeeId}-${matrixId}`)
  }

  /** Действие строки — реестр версии на типе назначения (строка кнопкой не является). */
  registryAction(employeeId: number, matrixId: number): Locator {
    return this.table.getByTestId(`assessor-registry-${employeeId}-${matrixId}`)
  }

  /** Ссылка «открытых сессий» строки — реестр сессий, суженный до версии. */
  openSessionsLink(employeeName: string, version: number): Locator {
    return this.row(employeeName, version).getByTestId('assessor-open-sessions-link')
  }

  /** Фильтр «Оценивающий» — выбор по ФИО (уходит employee_id). */
  async filterEmployee(name: string) {
    await this.page.getByTestId('assessors-filter-employee').click()
    await this.page.getByRole('option', { name, exact: true }).click()
  }

  /** Плашка-фильтр: требует замены | без права | есть открытые сессии. */
  chip(value: 'needs_replacement' | 'no_right' | 'with-open'): Locator {
    return this.page.getByTestId(`assessors-chip-${value}`)
  }
}

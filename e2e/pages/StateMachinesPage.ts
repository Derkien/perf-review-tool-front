import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Раздел «Стейт-машины» (openspec entity-state-transitions-journal): обзор с
 * перечнем типов и журналом переходов, страницы типов с матрицей каталога
 * (у цикла — схема стадий над матрицей). Журнал — за правом ROLE_R_AUDIT;
 * пункты группы «Стейт-машины» — в боковом меню, страница типа — /admin/state-machines/<тип>.
 */
export class StateMachinesPage extends AdminPage {
  readonly page: Page
  /** матрица «действие × состояние» страницы типа */
  readonly matrix: Locator
  readonly matrixTable: Locator
  /** журнал переходов (таблица и блок фильтров) */
  readonly journal: Locator
  readonly filterType: Locator
  readonly filterTransition: Locator
  readonly filterState: Locator
  readonly filterQ: Locator
  /** чип «Сущность #N» — журнал сужен до сущности из ссылки «Переходы» */
  readonly entityChip: Locator

  constructor(page: Page) {
    super(page)
    this.page = page
    this.matrix = page.getByTestId('sm-matrix')
    this.matrixTable = page.getByTestId('sm-matrix-table')
    this.journal = page.getByTestId('sm-journal')
    this.filterType = page.getByTestId('sm-filter-type')
    this.filterTransition = page.getByTestId('sm-filter-transition')
    this.filterState = page.getByTestId('sm-filter-state')
    this.filterQ = page.getByTestId('sm-filter-q')
    this.entityChip = page.getByTestId('sm-entity-chip')
  }

  /** пункт группы «Стейт-машины» в боковом меню («Журнал переходов», «Цикл ревью»…) */
  menuItem(name: string): Locator {
    return this.page.getByRole('treeitem', { name, exact: true })
  }

  /** обзор раздела: перечень типов + журнал */
  async open() {
    await this.gotoSection('/admin/state-machines')
    await this.journal.waitFor()
  }

  /** страница типа — по URL-роуту или через пункт меню */
  async openType(type: string) {
    await this.gotoSection(`/admin/state-machines/${type}`)
    await this.matrix.waitFor()
  }

  /** пункт меню раскрывает страницу типа (как выбирает пользователь); тип —
   *  для ожидания адреса: матрица обоих типов несёт один тестид */
  async openViaMenu(item: string, type: string) {
    await this.menuItem(item).locator('.p-panelmenu-item-content').click()
    await this.page.waitForURL((u) => u.hash.includes(`/state-machines/${type}`))
    await this.matrix.waitFor()
  }

  /** строка матрицы по имени перехода (тестид живёт в первой ячейке строки) */
  workflowRow(name: string): Locator {
    return this.matrix.getByTestId(`sm-row-${name}`).locator('xpath=ancestor::tr[1]')
  }

  /** строка журнала по id перехода (тестид на ячейке «Когда») */
  journalRow(id: number): Locator {
    return this.journal.getByTestId(`sm-journal-row-${id}`)
  }

  /** карточка типа на обзоре («Ассесмент-сессия», «Цикл ревью»…) */
  typeCard(type: string): Locator {
    return this.page.getByTestId(`sm-type-${type}`)
  }

  /** плашка быстрого фильтра: actor system/user, period 7/30 */
  chip(name: string): Locator {
    return this.page.getByTestId(`sm-chip-${name}`)
  }

  /** Select «Тип»: выбор по подписи с числом («Ассесмент-сессия · N») */
  async pickType(label: string) {
    await this.filterType.click()
    await this.page.getByRole('option', { name: new RegExp(`^${label}`) }).click()
    await this.page.waitForTimeout(600)
  }

  /** Ответ от журнала по фильтру: URL содержит параметр с ожидаемым значением. */
  async waitForJournalParam(param: string, value: string) {
    return this.page.waitForResponse((r) => {
      if (!r.url().includes('/admin/state-transitions')) return false
      return new URL(r.url()).searchParams.get(param) === value
    })
  }

  /** значок «создаёт задания» на схеме цикла — первый (на стенде переход с заданиями один) */
  assignmentBadge(): Locator {
    return this.page.getByTestId('wf-assignment-badge').first()
  }

  /** строка «Создаёт задания: …» в info-попапе значка */
  assignmentLine(): Locator {
    return this.page.getByTestId('wf-assignment-line')
  }
}

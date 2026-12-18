import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Разделы «Схемы переходов» и «Журнал переходов» (openspec
 * entity-state-transitions-journal, ред. 3/4): схемы — одна страница с переключателем
 * машин над схемой (пилюли из каталога, машина сменяется на месте; график по
 * умолчанию, таблица за переключателем; у цикла — схема стадий); журнал — отдельная
 * страница с фильтрами и «Обновить» в прибитом блоке фильтров, за правом ROLE_R_AUDIT.
 * Страница машины — /admin/state-machines/<тип> (типов в меню нет), журнал —
 * /admin/transitions-journal.
 * Окно переходов сущности (ссылка «Переходы» в карточках) — entityDialog.
 */
export class StateMachinesPage extends AdminPage {
  readonly page: Page
  /** переключатель машин — прибитая к верху полоса пилюль; заголовок машины под ней */
  readonly strip: Locator
  readonly title: Locator
  /** график машины — любой, включая цикл (вид «График») */
  readonly diagram: Locator
  /** переключатель «График / Таблица» страницы машины */
  readonly view: Locator
  /** матрица «действие × состояние» страницы машины — вид «Таблица» */
  readonly matrix: Locator
  readonly matrixTable: Locator
  /** журнал переходов раздела «Журнал переходов» (таблица и блок фильтров) */
  readonly journal: Locator
  readonly journalFilters: Locator
  readonly journalTable: Locator
  /** «Обновить» — в прибитом блоке фильтров */
  readonly refresh: Locator
  readonly filterType: Locator
  readonly filterTransition: Locator
  readonly filterState: Locator
  readonly filterQ: Locator
  /** чип «Сущность #N» — журнал сужен до сущности из адреса (ссылка из окна переходов) */
  readonly entityChip: Locator
  /** окно переходов сущности — журнал одной сущности поверх страницы */
  readonly entityDialog: Locator
  readonly entityJournal: Locator
  readonly entityJournalLink: Locator
  /** попап у значка графика */
  readonly pop: Locator

  constructor(page: Page) {
    super(page)
    this.page = page
    this.strip = page.locator('.sm-types')
    this.title = page.locator('.sm-title')
    this.diagram = page.getByTestId('sm-diagram')
    this.view = page.getByTestId('sm-view')
    this.matrix = page.getByTestId('sm-matrix')
    this.matrixTable = page.getByTestId('sm-matrix-table')
    this.journal = page.getByTestId('sm-journal')
    this.journalFilters = this.journal.locator('.app-table-filters')
    this.journalTable = page.getByTestId('sm-journal-table')
    this.refresh = this.journalFilters.getByTestId('sm-journal-refresh')
    this.filterType = page.getByTestId('sm-filter-type')
    this.filterTransition = page.getByTestId('sm-filter-transition')
    this.filterState = page.getByTestId('sm-filter-state')
    this.filterQ = page.getByTestId('sm-filter-q')
    this.entityChip = page.getByTestId('sm-entity-chip')
    this.entityDialog = page.getByTestId('entity-transitions-dialog')
    this.entityJournal = page.getByTestId('entity-journal')
    this.entityJournalLink = page.getByTestId('entity-journal-link')
    this.pop = page.getByTestId('sm-pop')
  }

  /** раздел схем без машины в адресе: открыта первая машина каталога */
  async open() {
    await this.gotoSection('/admin/state-machines')
    await this.typeCard('review_cycle').waitFor()
  }

  /** страница машины — по URL-роуту; открывается на графике */
  async openType(type: string) {
    await this.gotoSection(`/admin/state-machines/${type}`)
    await this.graph().waitFor()
  }

  /** пилюля переключателя меняет машину на месте (как выбирает пользователь) */
  async pickMachine(type: string) {
    await this.typeCard(type).click()
    await this.page.waitForURL((u) => u.hash.includes(`/state-machines/${type}`))
    await this.graph().waitFor()
  }

  /** положение полосы переключателя после прокрутки: верх и низ в пикселях от окна */
  async stripGeometry() {
    return this.strip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { top: Math.round(r.top), bottom: Math.round(r.bottom) }
    })
  }

  /** вид «График»: график машины — любой, включая цикл */
  graph(): Locator {
    return this.diagram
  }

  /** переключить вид страницы машины кнопкой, как делает пользователь */
  async pickView(label: 'График' | 'Таблица') {
    await this.view.getByRole('button', { name: label, exact: true }).click()
    await (label === 'Таблица' ? this.matrix : this.graph()).waitFor()
  }

  /** журнал переходов — отдельный раздел */
  async openJournal(query = '') {
    await this.gotoSection(`/admin/transitions-journal${query}`)
    await this.journal.waitFor()
  }

  /** строка матрицы по имени перехода (тестид живёт в первой ячейке строки) */
  workflowRow(name: string): Locator {
    return this.matrix.getByTestId(`sm-row-${name}`).locator('xpath=ancestor::tr[1]')
  }

  /** строка журнала по id перехода (тестид на ячейке «Когда») */
  journalRow(id: number): Locator {
    return this.journal.getByTestId(`sm-journal-row-${id}`)
  }

  /** пилюля машины в переключателе («Ассесмент-сессия», «Цикл ревью»…) */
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

  /** значок перехода в плашке линии: gate — переход за гейтом (data-on — включён ли),
   *  assignments — создаёт задания; names — имена переходов линии (параллельные — через «+») */
  badge(kind: 'gate' | 'assignments', names: string): Locator {
    return this.page.getByTestId(`sm-badge-${kind}-${names}`)
  }

  /** пункт легенды значков над графиком (только у машин с гейтами или заданиями) */
  legendItem(name: 'gate-on' | 'gate-off' | 'assignments'): Locator {
    return this.page.getByTestId(`sm-legend-${name}`)
  }

  /** узел состояния графика по коду */
  node(name: string): Locator {
    return this.page.getByTestId(`sm-node-${name}`)
  }

  /** линия перехода графика по именам переходов (параллельные — через «+»); переход из
   *  нескольких состояний — своя линия из каждого: from задаёт источник, иначе — первая */
  edge(names: string, from?: string): Locator {
    return this.page.locator(from
      ? `[data-testid="sm-edge-${names}"][data-from="${from}"]`
      : `[data-testid="sm-edge-${names}"]`).first()
  }

  /** значок «i» линии перехода */
  edgeInfo(names: string, from?: string): Locator {
    return from ? this.edge(names, from).getByTestId(`sm-info-${names}`)
      : this.page.getByTestId(`sm-info-${names}`).first()
  }

  /** значок «i» состояния */
  nodeInfo(name: string): Locator {
    return this.page.getByTestId(`sm-node-info-${name}`)
  }

  /** положение плавающей шапки журнала после прокрутки: верхи в пикселях от окна */
  async stickyGeometry() {
    return this.page.evaluate(() => {
      const top = (el: Element | null) => (el ? Math.round(el.getBoundingClientRect().top) : null)
      const table = document.querySelector('[data-testid="sm-journal-table"]')!
      const filters = table.querySelector('.app-table-filters')
      const thead = table.querySelector('thead')
      return {
        scrollY: Math.round(window.scrollY),
        filtersTop: top(filters),
        filtersBottom: filters ? Math.round(filters.getBoundingClientRect().bottom) : null,
        theadTop: top(thead),
      }
    })
  }
}

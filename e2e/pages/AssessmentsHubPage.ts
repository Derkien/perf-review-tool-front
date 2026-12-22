import { expect, Locator, Page } from '@playwright/test'

/**
 * Хаб «Оценки» (/#/assessments): ОДНА таблица — строки заданий, утверждения сессий
 * и «разбор» (change assessments-hub-single-table); состояние выбирается плашками
 * с числами (tables-unified-format): «Все оценки» / «Требует действия · N» (по
 * умолчанию) / «Ожидают · N» / «Завершено · N». «Все оценки» снимает фильтр
 * состояния — поиск и прочие фильтры тогда по всем заданиям.
 * У ожидающих — причина и следующий шаг, у активных — текстовое действие; гайд
 * «Как это работает»; счётчик в меню.
 */
export type HubState = 'Все оценки' | 'Требует действия' | 'Ожидают' | 'Завершено'

/** секция выбранного состояния */
const SECTION_TESTID: Record<HubState, string> = {
  'Все оценки': 'hub-all', 'Требует действия': 'hub-action', 'Ожидают': 'hub-waiting', 'Завершено': 'hub-done',
}

/** плашка состояния в строке фильтров таблицы */
const CHIP_TESTID: Record<HubState, string> = {
  'Все оценки': 'hub-state-all', 'Требует действия': 'hub-state-action',
  'Ожидают': 'hub-state-waiting', 'Завершено': 'hub-state-done',
}

export class AssessmentsHubPage {
  readonly page: Page
  readonly menuBadge: Locator
  readonly table: Locator
  readonly stateChips: Locator
  readonly emptyQueue: Locator
  readonly emptyFilter: Locator
  readonly counterNote: Locator
  readonly guideHead: Locator

  constructor(page: Page) {
    this.page = page
    this.menuBadge = page.locator('a[href="#/assessments"] .p-badge')
    this.table = page.getByTestId('assignments-table')
    this.stateChips = page.locator('[data-testid^="hub-state-"]')
    // пустые состояния: в «Требует действия» — «ничего не ждёт», в остальных — «нет»
    this.emptyQueue = page.getByTestId('empty-queue')
    this.emptyFilter = page.getByTestId('empty-filter')
    this.counterNote = page.getByTestId('counters-note')
    this.guideHead = page.locator('.guide-head')
  }

  async open() {
    await this.page.goto('/#/assessments')
    await this.stateChips.first().waitFor()
  }

  /** Легаси-роут /#/peer-review редиректит сюда — проверка переезда. */
  async openFromLegacyPeerReview() {
    await this.page.goto('/#/peer-review')
  }

  /** Плашка состояния: «<состояние> · N» (у «Все оценки» — число всех строк). */
  chip(state: HubState): Locator {
    return this.page.getByTestId(CHIP_TESTID[state])
  }

  /** Состояние — плашкой; раздел переключается на выбранное. */
  async selectState(state: HubState) {
    await this.chip(state).click()
    await expect(this.section).toHaveAttribute('data-testid', SECTION_TESTID[state])
  }

  /** Секция выбранного состояния (только section: фильтры hub-q / hub-type… тоже
   *  начинаются с «hub-»). */
  get section(): Locator {
    return this.page.locator('section[data-testid^="hub-"]')
  }

  /** Число в плашке состояния: «Ожидают · 3» → 3. */
  async countOf(state: HubState): Promise<number> {
    const label = await this.chip(state).textContent()
    return Number(label!.match(/(\d+)\s*$/)?.[1])
  }

  /** Число строк раздела — по подписи таблицы («строк: N»): раздел длиннее страницы
   *  (20 строк) в DOM целиком не рендерится — каунт «tbody tr» меньше числа плашки. */
  async rowsTotal(): Promise<number> {
    const label = await this.page.locator('.app-table .app-table-count').first().textContent()
    return Number(label!.match(/\d+/)![0])
  }

  /** Строка таблицы по подстроке (ФИО, тип задания, номер сессии). */
  row(text: string | RegExp): Locator {
    return this.table.getByRole('row').filter({ hasText: text }).first()
  }

  /** Строка задания по сотруднику и виду («Оценка · soft», «Самооценка…»). */
  taskRow(name: string, type: string): Locator {
    return this.table.getByRole('row').filter({ hasText: name }).filter({ hasText: type }).first()
  }

  /** Строка утверждения сессии — задание «Утверждение сессии» (действия «Утвердить» / «Вернуть»). */
  approvalRow(text: string | RegExp): Locator {
    return this.table.getByRole('row').filter({ hasText: 'Утверждение сессии' })
      .filter({ hasText: text }).first()
  }

  /** Строка разбора сессии — «Разбор сессии» (действие «Открыть карточку»). */
  reviewRow(text: string | RegExp): Locator {
    return this.table.getByRole('row').filter({ hasText: 'Разбор сессии' })
      .filter({ hasText: text }).first()
  }

  /** Строка анкеты подчинённого на принятие — по ФИО и имени цикла: очередь хаба
   *  идёт по всем живым циклам, один сотрудник может ждать решения в нескольких. */
  selfRow(name: string, cycleName: string): Locator {
    return this.table.getByRole('row').filter({ hasText: 'Анкета сотрудника' })
      .filter({ hasText: name }).filter({ hasText: cycleName }).first()
  }

  /** Текстовое действие строки: self | manager | self-review | peer | approve | return | review. */
  action(kind: 'self' | 'manager' | 'self-review' | 'peer' | 'approve' | 'return' | 'review'): Locator {
    return this.table.getByTestId(`act-${kind}`)
  }

  /** Метки неполноценности в строке утверждения (системные оценки, принудительное закрытие). */
  approvalMarks(sessionId: number): Locator {
    return this.table.getByTestId(`approval-marks-${sessionId}`)
  }

  /** Анкета подчинённого: вернуть на доработку с комментарием (сотрудник увидит его
   *  в «Моём ревью»); строка — по ФИО и циклу, окно ждём через [role=dialog]. */
  async returnSelf(name: string, cycleName: string, comment: string) {
    await this.selfRow(name, cycleName).getByTestId('hub-act-self-return').click()
    const dlg = this.page.locator('[data-testid="self-return-dialog"][role="dialog"]')
    await dlg.waitFor()
    await this.page.getByTestId('self-return-comment').fill(comment)
    await this.page.getByTestId('self-return-ok').click()
    await expect(this.page.getByText('Анкета возвращена на доработку')).toBeVisible()
    // уходящий анимацией диалог ловится strict-mode — ждём, пока уйдёт
    await expect(this.page.locator('.p-dialog-leave-active')).toHaveCount(0)
  }

  /** Анкета подчинённого: принять — подтверждение «Кого: ФИО»; ОК модалки
   *  скоупится диалогом (значок строки носит то же доступное имя). */
  async acceptSelf(name: string, cycleName: string) {
    await this.selfRow(name, cycleName).getByTestId('hub-act-self-accept').click()
    await this.page.getByRole('dialog').getByRole('button', { name: 'Принять', exact: true }).click()
    await expect(this.page.getByText('Анкета принята')).toBeVisible()
  }
}

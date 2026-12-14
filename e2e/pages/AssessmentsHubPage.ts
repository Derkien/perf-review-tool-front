import { expect, Locator, Page } from '@playwright/test'

/**
 * Хаб «Оценки» (/#/assessments): ОДНА таблица — строки заданий, утверждения сессий
 * и «разбор» (change assessments-hub-single-table); состояние выбирает фильтр с
 * числами: «Требует действия · N» (по умолчанию) / «Ожидают · N» / «Завершено · N».
 * У ожидающих — причина и следующий шаг, у активных — текстовое действие; гайд
 * «Как это работает»; счётчик в меню.
 */
export type HubState = 'Требует действия' | 'Ожидают' | 'Завершено'

const STATE_TESTID: Record<HubState, string> = {
  'Требует действия': 'hub-action', 'Ожидают': 'hub-waiting', 'Завершено': 'hub-done',
}

export class AssessmentsHubPage {
  readonly page: Page
  readonly menuBadge: Locator
  readonly table: Locator
  readonly stateFilter: Locator
  readonly stateCount: Locator
  readonly emptyQueue: Locator
  readonly emptyFilter: Locator
  readonly counterNote: Locator
  readonly guideHead: Locator

  constructor(page: Page) {
    this.page = page
    this.menuBadge = page.locator('a[href="#/assessments"] .p-badge')
    this.table = page.getByTestId('assignments-table')
    this.stateFilter = page.getByTestId('state-filter')
    this.stateCount = page.getByTestId('state-count')
    // пустые состояния: в «Требует действия» — «ничего не ждёт», в остальных — «нет»
    this.emptyQueue = page.getByTestId('empty-queue')
    this.emptyFilter = page.getByTestId('empty-filter')
    this.counterNote = page.getByTestId('counters-note')
    this.guideHead = page.locator('.guide-head')
  }

  async open() {
    await this.page.goto('/#/assessments')
    await this.stateFilter.waitFor()
  }

  /** Легаси-роут /#/peer-review редиректит сюда — проверка переезда. */
  async openFromLegacyPeerReview() {
    await this.page.goto('/#/peer-review')
  }

  /** Состояние — фильтр с числом строк; кнопка называется «<состояние> · N». */
  async selectState(state: HubState) {
    await this.stateFilter.getByRole('button', { name: new RegExp(`^${state}`) }).click()
    await expect(this.section).toHaveAttribute('data-testid', STATE_TESTID[state])
  }

  /** Секция выбранного состояния: hub-action / hub-waiting / hub-done
   *  (только section: фильтры hub-q / hub-type… тоже начинаются с «hub-»). */
  get section(): Locator {
    return this.page.locator('section[data-testid^="hub-"]')
  }

  /** Число в кнопке состояния: «Ожидают · 3» → 3. */
  async countOf(state: HubState): Promise<number> {
    const label = await this.stateFilter.getByRole('button', { name: new RegExp(`^${state}`) })
      .textContent()
    return Number(label!.match(/(\d+)\s*$/)?.[1])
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

  /** Текстовое действие строки: self | manager | self-review | peer | approve | return | review. */
  action(kind: 'self' | 'manager' | 'self-review' | 'peer' | 'approve' | 'return' | 'review'): Locator {
    return this.table.getByTestId(`act-${kind}`)
  }

  /** Метки неполноценности в строке утверждения (системные оценки, принудительное закрытие). */
  approvalMarks(sessionId: number): Locator {
    return this.table.getByTestId(`approval-marks-${sessionId}`)
  }
}

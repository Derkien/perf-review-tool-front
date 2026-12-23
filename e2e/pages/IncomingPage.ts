import { expect, type Locator, type Page } from '@playwright/test'
import { setStatuses } from '../helpers'

/**
 * Поток кадровых данных (change external-hr-events; единый импорт 20.12): «Импорт
 * данных» (/imports — одна таблица пакетов всех типов импорта, черновики сверху;
 * страница пакета /imports/<тип>/<id> — ступени мастера, «что сделано» применением,
 * журнал переходов и аудит вкладками) и «Решения по событиям» (/admin/hr-decisions —
 * очередь ручного привода). Один раздел — одна таблица (заказчик 20.12).
 */
export class IncomingPage {
  readonly page: Page
  /** единая таблица пакетов раздела «Импорт данных» */
  readonly batches: Locator
  /** страница пакета: заголовок «Пакет/Черновик #N» и мета «что это / где я» */
  readonly cardTitle: Locator
  readonly cardMeta: Locator
  /** «что сделано» применённого пакета — по каждому месту (ступень «Результат») */
  readonly cardEvents: Locator
  /** журнал переходов и аудит пакета — вкладки под итогом ступени «Результат» */
  readonly tracking: Locator
  /** раздел «Решения по событиям» и его очередь ждущих */
  readonly decisions: Locator
  readonly pendingDecisions: Locator

  constructor(page: Page) {
    this.page = page
    this.batches = page.getByTestId('imports-table')
    this.cardTitle = page.getByTestId('import-draft-title')
    this.cardMeta = page.getByTestId('import-draft-meta')
    this.cardEvents = page.getByTestId('hr-applied')
    this.tracking = page.getByTestId('import-tracking')
    this.decisions = page.getByTestId('hr-decisions')
    this.pendingDecisions = page.getByTestId('pending-decisions')
  }

  /** единый раздел импорта — таблица пакетов */
  async open() {
    await this.page.goto('/#/imports')
    await this.batches.waitFor()
  }

  /** все статусы таблицы пакетов (Т12: по умолчанию выбраны открытые — черновик,
   *  ошибка, истёк; применённые пакеты — сюда) */
  async showAllStatuses() {
    await setStatuses(this.page, this.page.getByTestId('imports-status-filter'), [], '/imports')
  }

  /** очередь ждущих решений — отдельный раздел */
  async openDecisions() {
    await this.page.goto('/#/admin/hr-decisions')
    await this.decisions.waitFor()
  }

  /** строка пакета: # · Пакет — файл · Тип импорта · Состояние · Строки · Изменён · Автор */
  batchRow(batchId: number): Locator {
    return this.batches.locator(`tbody tr:has([data-testid="import-open-${batchId}"])`)
  }

  /** страница пакета из строки (действие-значок «Открыть» / «Продолжить черновик»):
   *  адрес /imports/<тип>/<id> и заголовок ждут именно этот пакет */
  async openCard(batchId: number) {
    await this.batchRow(batchId).getByTestId(`import-open-${batchId}`).click()
    await expect(this.page).toHaveURL(new RegExp(`/imports/[^/?#]+/${batchId}$`))
    await this.cardTitle.waitFor()
  }

  /** вкладка журналов карточки по началу подписи («Журнал переходов», «Аудит»);
   *  вкладки ленивые: панель в DOM только у активной */
  tab(title: string): Locator {
    return this.tracking.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) })
  }

  /** очередь ждущих решений — заголовок с числом; пустая — таблица с пустым состоянием */
  async expectPending(n: number) {
    if (n === 0) {
      await expect(this.decisions.getByTestId('pending-decisions-empty')).toBeVisible()
      return
    }
    await expect(this.decisions.locator('.journal-title')).toHaveText(`Ждут решения: ${n}`)
  }

  /** «Применить» решение из очереди — подтверждение модалкой; запрос уходит с id решения */
  async applyDecision(decisionId: number) {
    const sending = this.page.waitForRequest((r) => r.method() === 'POST'
      && r.url().includes(`/hr-events/decisions/${decisionId}/apply`))
    await this.pendingDecisions.getByTestId(`hr-decision-apply-${decisionId}`).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: 'Применить решение?' })
    await confirm.getByRole('button', { name: 'Применить' }).click()
    return sending
  }
}

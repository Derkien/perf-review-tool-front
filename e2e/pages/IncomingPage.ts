import { expect, Locator, Page } from '@playwright/test'

/**
 * Раздел «Контроль → Входящие изменения» (change external-hr-events): очередь
 * решений ручного привода, режимы мест и список кадровых пакетов — чем обернулся
 * каждый. Пакет — сущность: список → карточка (/admin/incoming/:id).
 */
export class IncomingPage {
  readonly page: Page
  readonly tab: Locator
  /** очередь «Ждут решения» — только пока есть ждущие последствия мест в ручном приводе */
  readonly pending: Locator
  readonly pendingDecisions: Locator
  readonly batches: Locator
  readonly card: Locator
  /** «Кадровые события» карточки пакета — «что сделано» по каждому месту */
  readonly cardEvents: Locator

  constructor(page: Page) {
    this.page = page
    this.tab = page.getByTestId('incoming-tab')
    this.pending = page.getByTestId('incoming-pending')
    this.pendingDecisions = page.getByTestId('pending-decisions')
    this.batches = page.getByTestId('incoming-batches')
    this.card = page.getByTestId('incoming-card')
    this.cardEvents = page.getByTestId('batch-hr-events')
  }

  async open() {
    await this.page.goto('/#/admin/incoming')
    await this.tab.waitFor()
    await expect(this.batches).toBeVisible()
  }

  /** ссылка «тип · файл» строки пакета — ведёт на карточку */
  batchLink(batchId: number): Locator {
    return this.page.getByTestId(`incoming-open-${batchId}`)
  }

  /** строка пакета: Время · Источник · Автор · Статус · Строки · События · Ждёт решений · Изменения */
  batchRow(batchId: number): Locator {
    return this.batchLink(batchId).locator('xpath=ancestor::tr')
  }

  /** очередь ждущих решений — заголовок с числом (текст ассертит спек) */
  async expectPending(n: number) {
    if (n === 0) {
      await expect(this.pending).toHaveCount(0)
      return
    }
    await expect(this.pending).toContainText(`Ждут решения: ${n}`)
  }

  async openCard(batchId: number) {
    await this.batchLink(batchId).click()
    await this.card.waitFor()
  }

  /** «Применить» решение — подтверждение модалкой; запрос уходит с id решения.
   *  where — таблица решений: очередь списка (по умолчанию) или карточка пакета;
   *  список живёт в KeepAlive и в режиме карточки остаётся в DOM скрытым. */
  async applyDecision(decisionId: number, where: Locator | Page = this.page) {
    const sending = this.page.waitForRequest((r) => r.method() === 'POST'
      && r.url().includes(`/hr-events/decisions/${decisionId}/apply`))
    await where.getByTestId(`hr-decision-apply-${decisionId}`).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: 'Применить решение?' })
    await confirm.getByRole('button', { name: 'Применить' }).click()
    return sending
  }
}

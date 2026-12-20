import { expect, Locator, Page } from '@playwright/test'

/**
 * Разделы «Контроль → Пакеты импорта» (change external-hr-events: список кадровых
 * пакетов — чем обернулся каждый; пакет — сущность: список → карточка /admin/incoming/:id
 * с вкладками «События и решения / Журнал переходов / Аудит») и «Контроль → Решения по
 * событиям» (очередь ручного привода). Один раздел — одна таблица (заказчик 20.12).
 */
export class IncomingPage {
  readonly page: Page
  readonly batches: Locator
  readonly card: Locator
  /** раздел «Решения по событиям» */
  readonly decisions: Locator
  readonly pendingDecisions: Locator

  constructor(page: Page) {
    this.page = page
    this.batches = page.getByTestId('incoming-batches')
    this.card = page.getByTestId('incoming-card')
    this.decisions = page.getByTestId('hr-decisions')
    this.pendingDecisions = page.getByTestId('pending-decisions')
  }

  async open() {
    await this.page.goto('/#/admin/incoming')
    await this.batches.waitFor()
  }

  /** очередь ждущих решений — отдельный раздел */
  async openDecisions() {
    await this.page.goto('/#/admin/hr-decisions')
    await this.decisions.waitFor()
  }

  /** действие-значок строки: у пакета-итога — «Карточка пакета»; у черновика тому, кто
   *  вправе импортировать, — «Продолжить черновик» (в мастер), без права — карточка */
  rowAction(batchId: number): Locator {
    return this.page.locator(`[data-testid="incoming-open-${batchId}"], `
      + `[data-testid="incoming-continue-${batchId}"]`)
  }

  /** действие-значок «Карточка пакета» строки — ведёт на карточку (текст строки — в batchRow) */
  batchLink(batchId: number): Locator {
    return this.page.getByTestId(`incoming-open-${batchId}`)
  }

  /** действие-значок «Продолжить черновик» строки черновика (право импорта) */
  draftLink(batchId: number): Locator {
    return this.page.getByTestId(`incoming-continue-${batchId}`)
  }

  /** строка пакета: Время · Источник · Автор · Статус · Строки · События · Ждёт решений · Изменения */
  batchRow(batchId: number): Locator {
    return this.rowAction(batchId).locator('xpath=ancestor::tr')
  }

  /** карточка черновика (истёкшего): сказано, что применения не было; с правом импорта —
   *  кнопка в мастер */
  get draftNote(): Locator {
    return this.card.getByTestId('incoming-card-draft')
  }

  get continueFromCard(): Locator {
    return this.card.getByTestId('incoming-card-continue')
  }

  /** «Продолжить черновик» из списка — мастер черновика на странице направления:
   *  адрес с id и панель мастера ждут именно этот черновик */
  async continueDraft(batchId: number) {
    await this.draftLink(batchId).click()
    await expect(this.page).toHaveURL(new RegExp(`/imports/[^/?#]+\\?draft=${batchId}(?:&|$)`))
    await expect(this.page.getByTestId(`import-panel-${batchId}`)).toBeVisible()
  }

  /** очередь ждущих решений — заголовок с числом; пустая — таблица с пустым состоянием */
  async expectPending(n: number) {
    if (n === 0) {
      await expect(this.decisions.getByTestId('pending-decisions-empty')).toBeVisible()
      return
    }
    await expect(this.decisions.locator('.journal-title')).toHaveText(`Ждут решения: ${n}`)
  }

  async openCard(batchId: number) {
    await this.batchLink(batchId).click()
    await this.card.waitFor()
  }

  /** вкладка карточки — по началу подписи («Журнал переходов», «Аудит») */
  tab(title: string): Locator {
    return this.card.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) })
  }

  /** «Кадровые события» карточки пакета — «что сделано» по каждому месту (вкладка «События и решения») */
  get cardEvents(): Locator {
    return this.page.getByTestId('batch-hr-events')
  }

  /** «Применить» решение — подтверждение модалкой; запрос уходит с id решения.
   *  where — таблица решений: очередь раздела «Решения по событиям» (по умолчанию) или
   *  вкладка «События и решения» карточки пакета. */
  async applyDecision(decisionId: number, where: Locator | Page = this.page) {
    const sending = this.page.waitForRequest((r) => r.method() === 'POST'
      && r.url().includes(`/hr-events/decisions/${decisionId}/apply`))
    await where.getByTestId(`hr-decision-apply-${decisionId}`).click()
    const confirm = this.page.getByRole('dialog').filter({ hasText: 'Применить решение?' })
    await confirm.getByRole('button', { name: 'Применить' }).click()
    return sending
  }
}

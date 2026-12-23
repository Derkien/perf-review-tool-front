import { expect, Locator, Page, type Request } from '@playwright/test'
import { pickReasonPreset } from '../helpers'
import { AdminPage } from './AdminPage'

/**
 * Реестр «Анкеты цикла» (/#/self-reviews, change self-review-acceptance): одна таблица
 * анкет цикла — приём/возврат/отмена принятия/исправление текста с причиной, пиры на
 * месте (PeerEditDialog), отправка принятых на оценки (строкой и массой, один запрос).
 * POM открывает раздел по адресу (gotoSection); login() только кладёт токен — приложение
 * открывает open(). Диалоги ждут через [role=dialog] (грабли: ловить уходящий анимацией).
 */
export class SelfReviewsPage extends AdminPage {
  readonly table: Locator
  readonly cycleFilter: Locator
  readonly search: Locator
  /** шапка выбора «отметить всех» — сам input (toBeChecked работает с input); колонки
   *  выбора может не быть — отметить нечего (Т7): тогда count 0 */
  readonly checkAll: Locator
  /** галочки строк (без шапки) — только у применимых строк (Т7) */
  readonly rowChecks: Locator
  /** первая ячейка заголовков: с колонкой выбора она пустая, без неё — «Сотрудник» */
  readonly firstHeader: Locator
  /** плавающая панель массы — видна, только когда есть выбор */
  readonly massBar: Locator

  constructor(page: Page) {
    super(page)
    this.table = page.getByTestId('self-reviews-table')
    this.cycleFilter = page.getByTestId('self-reviews-cycle')
    this.search = page.getByTestId('self-reviews-q')
    this.checkAll = this.table.getByTestId('self-reviews-check-all').locator('input')
    this.rowChecks = this.table.locator('[data-testid^="self-reviews-check-"]:not([data-testid="self-reviews-check-all"])')
    this.firstHeader = this.table.locator('thead th').first()
    this.massBar = page.getByRole('toolbar', { name: 'Действия с выбранными' })
  }

  async open(cycleId?: number) {
    await this.gotoSection(cycleId ? `/self-reviews?cycle_id=${cycleId}` : '/self-reviews')
    await this.table.waitFor()
    // маска загрузки lazy-таблицы уходит после ответа реестра
    await this.page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 })
      .catch(() => {})
  }

  /** строка анкеты сотрудника (ФИО — текст ячейки) */
  row(employeeName: string): Locator {
    return this.table.getByRole('row').filter({ hasText: employeeName })
  }

  /** действие строки — значок по aria-label (стабильный селектор, Т4) */
  rowAction(employeeName: string, ariaLabel: string): Locator {
    return this.row(employeeName).getByRole('button', { name: ariaLabel, exact: true })
  }

  /** плашка статуса строки — экранная проверка шага */
  statusTag(employeeName: string): Locator {
    return this.row(employeeName).locator('[data-testid^="self-reviews-status-"]')
  }

  async expectStatus(employeeName: string, label: string | RegExp) {
    await expect(this.statusTag(employeeName)).toHaveText(label)
  }

  /** значения нажатых плашек статусов (по testid; канонная «Все» — 'all') */
  private pressedStatusChips(): Promise<string[]> {
    return this.page.locator('[data-testid^="self-reviews-status-"][aria-pressed="true"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!.slice('self-reviews-status-'.length)))
  }

  /** Плашка статуса — быстрый фильтр (Т9): в таблице остаются строки только этого
   *  статуса — прочие нажатые снимаются (при открытии нажаты открытые статусы, Т12;
   *  нажатая «Все» гаснет, когда снимают один из статусов). Плашки — в блоке фильтров
   *  каркаса, вне самой таблицы: ищем по странице; после каждого клика состав
   *  перечитывается. Подпись на ответ ставится до первого клика. */
  async clickStatusChip(value: string): Promise<void> {
    const listed = this.page.waitForResponse((r) => {
      const url = new URL(r.url())
      return r.request().method() === 'GET' && url.pathname.endsWith('/reviews/self-reviews')
        && url.searchParams.get('status') === value
    })
    for (;;) {
      const others = (await this.pressedStatusChips()).filter((v) => v !== value)
      if (!others.length) break
      await this.page.getByTestId(`self-reviews-status-${others[0]}`).click()
    }
    if (!(await this.pressedStatusChips()).includes(value))
      await this.page.getByTestId(`self-reviews-status-${value}`).click()
    const res = await listed
    expect(res.ok(), `список под статусом «${value}»`).toBe(true)
    await this.page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 })
      .catch(() => {})
  }

  /** Все статусы (Т12): при открытии нажаты открытые; сцены с принятыми и разосланными
   *  анкетами снимают выбор целиком — клик ждёт уходящий запрос без параметра status. */
  async showAllStatuses(): Promise<void> {
    if (!(await this.pressedStatusChips()).length) return
    const listed = this.page.waitForResponse((r) => {
      const url = new URL(r.url())
      return r.request().method() === 'GET' && url.pathname.endsWith('/reviews/self-reviews')
        && !url.searchParams.get('status')
    })
    for (;;) {
      const [first] = await this.pressedStatusChips()
      if (!first) break
      await this.page.getByTestId(`self-reviews-status-${first}`).click()
    }
    const res = await listed
    expect(res.ok(), 'реестр во всех статусах').toBe(true)
    await this.page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 })
      .catch(() => {})
  }

  /** Выбрать цикл селектором фильтров (строки реестра — выбранного цикла). */
  async selectCycle(cycleName: string) {
    const loaded = this.page.waitForResponse((r) =>
      r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/reviews/self-reviews'))
    await this.cycleFilter.click()
    await this.page.locator('.p-select-overlay').last()
      .getByRole('option', { name: cycleName }).click()
    const res = await loaded
    expect(res.ok(), 'реестр выбранного цикла').toBe(true)
    await this.page.locator('.p-datatable-mask').waitFor({ state: 'detached', timeout: 8000 })
      .catch(() => {})
  }

  /** Галочка массы у строки анкеты (есть только у применимых строк, Т7). */
  rowCheck(employeeName: string): Locator {
    return this.row(employeeName).locator('[data-testid^="self-reviews-check-"]')
  }

  /** Отметить строку галочкой массы (только применимые строки дают галочку, Т7). */
  async checkRow(employeeName: string) {
    await this.rowCheck(employeeName).click()
  }

  /** Принять анкету: подтверждение с «Кого: ФИО» → запрос → тост. */
  async accept(employeeName: string) {
    await this.rowAction(employeeName, 'Принять').click()
    // ОК модалки скоупится диалогом: значок строки носит то же доступное имя
    await this.dialog().getByRole('button', { name: 'Принять', exact: true }).click()
    await expect(this.page.getByText('Анкета принята')).toBeVisible()
  }

  /** Вернуть на доработку: диалог с комментарием (увидит сотрудник). */
  async returnForRework(employeeName: string, comment: string) {
    await this.rowAction(employeeName, 'Вернуть на доработку').click()
    const dlg = this.page.locator('[data-testid="self-rev-return-dialog"][role="dialog"]')
    await dlg.waitFor()
    await this.page.getByTestId('self-rev-return-comment').fill(comment)
    await this.page.getByTestId('self-rev-return-ok').click()
    await expect(this.page.getByText('Анкета возвращена на доработку')).toBeVisible()
    await this.waitDialogClosed()
  }

  /** Отменить принятие: единое окно причины (Ф6) — пресет из справочника обязателен,
   *  комментарий по желанию; ассерт — уходящий запрос несёт выбранный пресет. */
  async reopenWithPreset(employeeName: string, preset: string): Promise<void> {
    await this.rowAction(employeeName, 'Отменить принятие').click()
    await this.reopenDialog().waitFor()
    await expect(this.page.getByTestId('reason-confirm')).toBeDisabled() // без пресета нельзя
    const reopening = this.page.waitForResponse((r) => r.request().method() === 'POST'
      && new URL(r.url()).pathname.endsWith('/reopen'))
    await pickReasonPreset(this.page, preset)
    await this.page.getByTestId('reason-confirm').click()
    const res = await reopening
    expect(res.status(), `отмена принятия: ${await res.text()}`).toBeLessThan(300)
    expect(res.request().postDataJSON()).toMatchObject({ reason: preset })
    await expect(this.page.getByText('Принятие отменено')).toBeVisible()
    await this.waitDialogClosed()
  }

  /** Исправить текст принятой анкеты: правка достижения + причина пресетом. */
  async correctText(employeeName: string, achievementText: string, preset: string) {
    await this.rowAction(employeeName, 'Исправить текст').click()
    const dlg = this.page.locator('[data-testid="self-rev-correct-dialog"][role="dialog"]')
    await dlg.waitFor()
    await dlg.getByPlaceholder(/Что сделал/).first().fill(achievementText)
    await dlg.getByRole('button', { name: preset, exact: true }).click()
    await this.page.getByTestId('self-rev-correct-ok').click()
    await expect(this.page.getByText('Текст анкеты исправлен')).toBeVisible()
    await this.waitDialogClosed()
  }

  /** Пиры на месте: готовый PeerEditDialog — добавить сотрудника и сохранить. */
  async addPeer(employeeName: string, peerName: string) {
    await this.rowAction(employeeName, 'Пиры').click()
    const dlg = this.page.getByRole('dialog').filter({ hasText: `Пиры: ${employeeName}` })
    await dlg.waitFor()
    // «Поиск по ФИО» — подпись триггера Select (поле поиска живёт в оверлее,
    // append-to="body"): открываем триггер, вариант берём из последнего оверлея
    await dlg.locator('.p-select').click()
    await this.page.locator('.p-select-overlay').last()
      .getByRole('option', { name: peerName }).click()
    await dlg.getByRole('button', { name: 'Добавить в список' }).click()
    await dlg.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(this.page.getByText('Список пиров сохранён')).toBeVisible()
    await this.page.keyboard.press('Escape')
    await this.waitDialogClosed()
  }

  /** Отправить принятую анкету на оценки (строкой): подтверждение → запрос. */
  async sendForReview(employeeName: string) {
    const sent = this.page.waitForResponse((r) => {
      const url = new URL(r.url())
      return r.request().method() === 'POST' && url.pathname.endsWith('/reviews/self-reviews/send')
    })
    await this.rowAction(employeeName, 'Отправить на оценку').click()
    await this.dialog().getByRole('button', { name: 'Отправить', exact: true }).click()
    const res = await sent
    expect(res.ok(), 'рассылка принятых анкет').toBe(true)
    return (await res.json()) as Promise<{ sent: number;
      blocked: { id: number; employee_name: string; reason: string }[] }>
  }

  /** Массовая отправка выбранных (Т7: масса — ровно один запрос со всеми id):
   *  подтверждение → все тела запросов рассылки равны [ids] (порядок не контракт)
   *  → тост «Отправлено: N». */
  async sendSelected(ids: number[]) {
    const bodies: number[][] = []
    const collect = (rq: Request) => {
      if (rq.method() === 'POST' && new URL(rq.url()).pathname.endsWith('/reviews/self-reviews/send')) {
        bodies.push(((rq.postDataJSON() as { ids: number[] }).ids).sort((a, b) => a - b))
      }
    }
    this.page.on('request', collect)
    await this.page.getByTestId('self-rev-mass-send').click()
    await this.dialog().getByRole('button', { name: 'Отправить', exact: true }).click()
    await expect(this.page.getByText(`Отправлено: ${ids.length}`, { exact: true })).toBeVisible()
    this.page.off('request', collect)
    expect(bodies, 'масса — один запрос со всеми id').toEqual([[...ids].sort((a, b) => a - b)])
  }

  /** Модалка отказов «Не отправлено — нет пиров» — закрыть «Понятно». */
  async expectBlockedModal(names: string[]) {
    const dlg = this.page.getByRole('dialog').filter({ hasText: 'Не отправлено — нет пиров' })
    await dlg.waitFor()
    for (const n of names) await expect(dlg).toContainText(n)
    await dlg.getByRole('button', { name: 'Понятно' }).click()
    await this.waitDialogClosed()
  }

  /** Пояснение над таблицей «Анкет без пиров: N» (число сервера no_peers). */
  noPeersNote(): Locator {
    return this.page.getByTestId('self-reviews-no-peers')
  }

  /** Окно «Отменить принятие» — без действия; открытие — rowAction(name, aria-label). */
  reopenDialog(): Locator {
    return this.page.getByTestId('self-rev-reason-dialog')
  }

  /** Плашка «некому рассылать» в строке (пиров нет — на оценки не отправить). */
  noPeersTag(employeeName: string): Locator {
    return this.row(employeeName).locator('[data-testid^="self-reviews-no-peers-"]')
  }

  /** Уходящий анимацией диалог ловится strict-mode — ждём, пока уйдёт. */
  async waitDialogClosed() {
    await expect(this.page.locator('.p-dialog-leave-active')).toHaveCount(0)
  }
}

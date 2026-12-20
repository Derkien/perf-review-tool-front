import { expect, Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Карточка калибровочной сессии (/calibration/:id) — единый интерфейс по ролям
 * (К.5): очередь с навигацией «← →» и прогрессом, пакет сотрудника, голос,
 * вскрытие и предложение финала у ведущего, фиксация у лидера/права, вкладка
 * «Результаты» с историей голосов.
 */
export class CalibrationSessionPage extends AdminPage {
  readonly status: Locator
  readonly queue: Locator
  readonly voteCard: Locator

  constructor(page: Page) {
    super(page)
    this.status = page.getByTestId('calibration-session-status')
    this.queue = page.getByTestId('calibration-queue')
    this.voteCard = page.getByTestId('calibration-vote-card')
  }

  async open(sessionId: number) {
    await this.gotoSection(`/calibration/${sessionId}`)
    await this.status.waitFor()
  }

  /** Ждать статус сессии («Идёт» после джобы автооткрытия — до 90 секунд). */
  async expectStatus(label: string, timeout = 95_000) {
    await expect(this.status).toHaveText(label, { timeout })
  }

  /** Открыть пакет сотрудника действием из очереди; пакет — по testid сотрудника. */
  async openPack(employeeId: number) {
    await this.queue.getByTestId(`calibration-open-pack-${employeeId}`).click()
    await this.page.getByTestId(`calibration-pack-${employeeId}`).waitFor()
  }

  async nextEmployee() {
    await this.page.getByTestId('calibration-pack-next').click()
  }

  /** Голос участника: буква и комментарий → «Проголосовать». */
  async vote(letter: string, comment: string) {
    await this.voteCard.getByRole('button', { name: letter, exact: true }).click()
    if (comment) await this.page.getByTestId('calibration-vote-comment').fill(comment)
    await this.page.getByTestId('calibration-vote').click()
    await this.page.locator('.p-toast', { hasText: 'Голос принят' }).waitFor()
  }

  /** Смена голоса после вскрытия — с причиной (обязательна). */
  async revote(letter: string, reason: string) {
    await this.voteCard.getByRole('button', { name: letter, exact: true }).click()
    await this.page.getByTestId('calibration-revote-comment').fill(reason)
    await this.page.getByTestId('calibration-revote').click()
    await this.page.locator('.p-toast', { hasText: 'Голос изменён' }).waitFor()
  }

  /** Ведущий: вскрыть голоса текущего пункта. */
  async reveal() {
    await this.page.getByTestId('calibration-reveal').click()
    await this.page.locator('.p-toast').waitFor()
  }

  /** Ведущий: предложить финал (буква, погран. метка, комментарий). */
  async proposeFinal(letter: string, flag: string, comment: string) {
    await this.voteCard.getByRole('button', { name: letter, exact: true }).click()
    await this.page.getByTestId('calibration-final-borderline').fill(flag)
    await this.page.getByTestId('calibration-final-comment').fill(comment)
    await this.page.getByTestId('calibration-finalize').click()
    await this.page.locator('.p-toast', { hasText: 'Финал предложен' }).waitFor()
  }

  /** Лидер/право: зафиксировать финал модалкой (буква, метка, комментарий). */
  async fixFinal(letter: string, flag: string, comment: string) {
    await this.page.getByTestId('calibration-fix-open').click()
    const dialog = this.page.getByTestId('calibration-fix-dialog')
    await dialog.waitFor()
    await dialog.getByTestId('calibration-fix-letter').getByRole('button', { name: letter, exact: true }).click()
    await dialog.getByTestId('calibration-fix-flag').fill(flag)
    await dialog.getByTestId('calibration-fix-comment').fill(comment)
    await dialog.getByTestId('calibration-fix-apply').click()
    await this.page.locator('.p-toast', { hasText: 'Финал зафиксирован' }).waitFor()
  }

  /** Ведущий: «Завершить обсуждение» — сессия в «Итоги». */
  async endDiscussion() {
    await this.page.getByTestId('calibration-end-discussion').click()
    await this.page.locator('.p-toast', { hasText: 'Итоги' }).waitFor()
  }

  /** Вкладка «Результаты»: строка сотрудника с историей смен. */
  async openResults() {
    await this.page.getByTestId('tab-results').click()
    await this.page.getByTestId('calibration-results').waitFor()
  }

  resultRow(employeeName: string): Locator {
    return this.page.getByTestId('calibration-results').getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: employeeName }) })
  }
}

import { expect, Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Раздел «Калибровки» (/calibration): одна таблица черновиков и сессий с
 * фильтрами статуса/цикла/поиском, серверная пагинация (К.2); «Создать сессию»
 * ведёт в мастер черновика. Действия строки — значками (Т4).
 */
export class CalibrationListPage extends AdminPage {
  readonly table: Locator
  readonly createBtn: Locator

  constructor(page: Page) {
    super(page)
    this.table = page.getByTestId('calibration')
    this.createBtn = page.getByTestId('calibration-create')
  }

  async open() {
    await this.gotoSection('/calibration')
    await this.table.waitFor()
  }

  /** Статус строки: у черновиков и сессий отдельные нумерации — testid плашки
   *  содержит и тип строки, и id сущности. */
  statusOf(kind: 'draft' | 'session', id: number): Locator {
    return this.table.getByTestId(`calibration-status-${kind}-${id}`)
  }

  row(id: number): Locator {
    return this.table.getByRole('row').filter({ has: this.page.getByTestId(`calibration-open-${id}`)
      .or(this.page.getByTestId(`calibration-resume-${id}`)) })
  }

  /** Плашка статуса — быстрый фильтр (Т9): клик оставляет в таблице строки только
   *  этого статуса. Подпись на ответ ставится до клика; ответ — страница сессий.
   *  Возвращает total ответа и параметр state запроса (D5: плашка спрятанного
   *  состояния держит state=all). */
  async clickStatusChip(value: 'draft' | 'closed'): Promise<{ total: number; state: string | null }> {
    const listed = this.page.waitForResponse((r) => {
      const url = new URL(r.url())
      return r.request().method() === 'GET' && url.pathname.endsWith('/calibration/sessions')
        && url.searchParams.get('status') === value
    })
    await this.table.getByTestId(`calibration-status-chip-${value}`).click()
    const res = await listed
    expect(res.ok(), `список под плашкой «${value}»`).toBe(true)
    const body = await res.json() as { total: number }
    return { total: body.total, state: new URL(res.url()).searchParams.get('state') }
  }

  /** Подписи плашек статуса в строках, которые показывает таблица. */
  rowStatusLabels(): Promise<string[]> {
    return this.table.locator('[data-testid^="calibration-status-draft-"], '
      + '[data-testid^="calibration-status-session-"]').allInnerTexts()
  }

  /** «Создать сессию» — цикл уже выбран фильтром (активный по умолчанию):
   *  черновик рождается с предложением, мастер открывается на «Составе». */
  async createDraft(expectedDraftPath: RegExp): Promise<number> {
    await this.createBtn.click()
    await this.page.waitForURL(expectedDraftPath)
    const id = Number((this.page.url().match(/drafts\/(\d+)/) || [])[1])
    expect(id, 'id черновика из адреса мастера').toBeGreaterThan(0)
    return id
  }

  /** Удалить черновик с подтверждением (модалка useAppConfirm). */
  async deleteDraft(id: number) {
    await this.table.getByTestId(`calibration-delete-${id}`).click()
    await this.dialog().getByRole('button', { name: 'Удалить', exact: true }).click()
    await expect(this.table.getByTestId(`calibration-delete-${id}`)).toHaveCount(0)
  }
}

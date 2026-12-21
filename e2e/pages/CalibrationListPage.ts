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

  /** Фильтр статуса (Select): выбор значения или сброс (null). */
  async filterStatus(value: string | null) {
    const select = this.table.getByTestId('calibration-status-filter')
    if (value === null) {
      await select.getByRole('button', { name: /Clear/i }).click()
    } else {
      await select.click()
      await this.page.getByRole('option', { name: value, exact: true }).click()
    }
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

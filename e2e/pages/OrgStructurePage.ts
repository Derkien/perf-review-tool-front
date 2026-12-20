import { Locator, Page } from '@playwright/test'

/**
 * Раздел админки «Подразделения» — дерево подразделений таблицей: у подразделения
 * руководитель и источник («из книги», «выведен», «назначен у нас»), назначение
 * у нас — окном выбора сотрудника, снятие назначения — модалкой
 * (change org-unit-heads).
 */
export class OrgStructurePage {
  readonly page: Page
  readonly panel: Locator
  /** окно назначения руководителя (открыто — пока в нём не нажали «Назначить»/«Отмена») */
  readonly dialog: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.getByRole('tabpanel', { name: 'Подразделения' })
    this.dialog = page.getByTestId('unit-head-dialog')
  }

  async open() {
    await this.page.goto('/#/admin/org-structure')
    await this.panel.getByTestId('org-units').waitFor()
  }

  /** строка подразделения по id */
  row(unitId: number): Locator {
    return this.panel.getByTestId('org-units').locator('tbody tr')
      .filter({ has: this.page.getByTestId(`org-unit-${unitId}`) })
  }

  /** колонка «Руководитель»: имя и источник либо «нет руководителя» */
  headOf(unitId: number): Locator {
    return this.panel.getByTestId(`org-unit-head-${unitId}`)
  }

  /** «Назначить» — только у подразделения без руководителя */
  assign(unitId: number): Locator {
    return this.panel.getByTestId(`org-unit-assign-${unitId}`)
  }

  /** «Снять назначение» — только у назначенного у нас */
  clear(unitId: number): Locator {
    return this.panel.getByTestId(`org-unit-clear-${unitId}`)
  }

  /** в открытом окне выбрать сотрудника по подстроке ФИО (список — с фильтром) */
  async pick(name: string) {
    await this.dialog.getByTestId('unit-head-pick').click()
    await this.page.getByRole('option').filter({ hasText: name }).click()
  }

  /** в открытом окне нажать «Назначить» (уходящий запрос ждёт спек — page.waitForRequest) */
  async confirm(): Promise<void> {
    await this.dialog.getByTestId('unit-head-confirm').click()
  }
}

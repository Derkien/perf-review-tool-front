import { Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Разделы «Права доступа» и «Пользователи и роли» (change access-rights-matrix):
 * матрица «право × роль» с черновиком и одним сохранением; смена роли/блокировка
 * через окно последствий. Селекты скоупятся на панель вкладки — панели разделов
 * живут в DOM одновременно (AdminPage).
 */
export class AdminRightsPage extends AdminPage {
  readonly rightsPanel: Locator
  readonly matrix: Locator
  readonly usersPanel: Locator

  constructor(page: Page) {
    super(page)
    this.rightsPanel = this.panel('Права доступа')
    this.matrix = this.rightsPanel.getByTestId('rights-matrix')
    this.usersPanel = this.panel('Пользователи и роли')
  }

  async gotoRights() {
    await this.gotoSection('/admin/rights')
    await this.matrix.waitFor()
  }

  async gotoUsers() {
    await this.gotoSection('/admin/users')
    await this.usersPanel.getByTestId('users').waitFor()
  }

  /** Переключатель ячейки роль × право (data-testid на корне, input внутри). */
  cell(role: string, code: string): Locator {
    return this.rightsPanel.getByTestId(`cell-${role}-${code}`).locator('input')
  }

  /** Поиск по праву. */
  async search(text: string) {
    await this.rightsPanel.getByTestId('filter-rights-q').fill(text)
  }

  /** Вкладка раздела каталога (метка группы; пробелы в testid — дефисы). */
  tab(group: string): Locator {
    return this.rightsPanel.getByTestId(`rights-tab-${group.replaceAll(' ', '-')}`)
  }

  /** Метки раздела у строк глобального поиска. */
  rowGroups(): Locator {
    return this.rightsPanel.getByTestId('rights-row-group')
  }

  /** Значок «право без ролей» у строки. */
  permWarn(code: string): Locator {
    return this.rightsPanel.getByTestId(`rights-perm-warn-${code}`)
  }

  /** Значок «роль без пользователей» в заголовке колонки. */
  roleWarn(role: string): Locator {
    return this.rightsPanel.getByTestId(`rights-role-warn-${role}`)
  }

  /** Плашка «Только проблемы» (сводка числом и фильтр). */
  problemsChip(): Locator {
    return this.rightsPanel.getByTestId('rights-chip-problems')
  }

  /** Черновой трей (виден только при изменениях). */
  tray(): Locator {
    return this.rightsPanel.getByTestId('rights-tray')
  }

  /** Число изменений трейа: «Изменения: N». */
  trayCount(): Locator {
    return this.rightsPanel.getByTestId('rights-tray-count')
  }

  /** Кнопки черновика. */
  traySave(): Locator {
    return this.rightsPanel.getByTestId('rights-tray-save')
  }

  trayCancel(): Locator {
    return this.rightsPanel.getByTestId('rights-tray-cancel')
  }

  /** Число пользователей роли в заголовке колонки — ссылка в «Пользователи и роли». */
  roleUsers(role: string): Locator {
    return this.rightsPanel.getByTestId(`role-users-${role}`)
  }

  /** Действие строки пользователей — окно «Роль и доступ». */
  userRoleAction(userId: number): Locator {
    return this.usersPanel.getByTestId(`user-role-${userId}`)
  }

  /** Окно последствий (RoleChangeDialog). */
  impactDialog(): Locator {
    return this.page.getByTestId('role-change-dialog')
  }

  /** Выбор роли цели в окне последствий. */
  async pickTargetRole(roleLabel: string) {
    await this.impactDialog().getByTestId('role-change-role').click()
    await this.page.getByRole('option', { name: roleLabel, exact: true }).click()
  }

  /** Кнопка подтверждения окна («Сменить роль» / «Заблокировать»). */
  impactConfirm(): Locator {
    return this.page.getByTestId('role-change-confirm')
  }

  /** Вид «Что осталось решить» после применения. */
  leftovers(): Locator {
    return this.page.getByTestId('leftovers-list')
  }
}

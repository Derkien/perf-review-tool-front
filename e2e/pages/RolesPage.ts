import { Locator, type Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Раздел «Роли» и страница «Мои права» (change access-role-cards): список ролей →
 * карточка роли (состав роли, пересечения), «Мои права» — сводка своих прав из шапки.
 */
export class RolesPage extends AdminPage {
  readonly rolesPanel: Locator
  readonly card: Locator

  constructor(page: Page) {
    super(page)
    this.rolesPanel = this.panel('Роли')
    this.card = this.rolesPanel.getByTestId('role-card')
  }

  async gotoRoles() {
    await this.gotoSection('/admin/roles')
    await this.rolesPanel.getByTestId('roles-table').waitFor()
  }

  /** Открыть карточку роли по коду. */
  async openRole(code: string) {
    await this.rolesPanel.getByTestId(`role-open-${code}`).click()
    await this.card.getByTestId('role-card-title').waitFor()
  }

  roleUsers(code: string): Locator {
    return this.rolesPanel.getByTestId(`role-users-${code}`)
  }

  intersectionsIcon(code: string): Locator {
    return this.rolesPanel.getByTestId(`role-intersections-${code}`)
  }

  /** Число-сводка группы прав — ссылка на матрицу с фильтром группы (Т5). */
  groupCount(group: string): Locator {
    return this.card.getByTestId(`role-card-group-${group.replaceAll(' ', '-')}`)
  }
}

  /** Страница «Мои права» (/my-rights) — вход из меню профиля в шапке, любому вошедшему. */
export class MyRightsPage {
  readonly page: Page
  readonly root: Locator

  constructor(page: Page) {
    this.page = page
    this.root = page.getByTestId('my-rights')
  }

  /** Вход по диплинку приёмки (П6): сотрудник и раздел сразу. */
  async gotoByDeepLink(email: string, role: string) {
    await this.page.goto(`/#/login?as=${email}&role=${role}&redirect=%2Fmy-rights`)
    await this.root.waitFor()
  }

  /** Вход обычный + меню профиля в шапке: клик на аватар → «Мои права» (Н11; заказчик
   *  23.12: «сделаем выпадающее меню по клику на профиль»). */
  async gotoFromHeader(email: string, role: string) {
    await this.page.goto('/#/login?as=' + email + '&role=' + role)
    await this.page.getByTestId('profile-button').click()
    await this.page.getByRole('menuitem', { name: 'Мои права' }).click()
    await this.root.waitFor()
  }

  intersections(): Locator {
    return this.page.getByTestId('my-rights-intersections')
  }

  noIntersections(): Locator {
    return this.page.getByTestId('my-rights-no-intersections')
  }

  right(code: string): Locator {
    return this.page.getByTestId(`my-right-${code}`)
  }

  /** строка права целиком: название + описание (развёрнутый вид администратора) */
  rightRow(code: string): Locator {
    return this.right(code).locator('..')
  }
}

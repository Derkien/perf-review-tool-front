import { expect, test } from '@playwright/test'
import { USERS } from './helpers'
import { AdminRightsPage } from './pages/AdminRightsPage'
import { MyRightsPage, RolesPage } from './pages/RolesPage'

/**
 * Карточка роли, «Мои права», пересечения ролей (change access-role-cards, приказ
 * 22.12 order:54, order:78):
 * 1. «Роли» — список → карточка: описание, открытые разделы меню, действия словами
 *    по группам, пользователи роли; числа — ссылками (матрица с фильтром группы,
 *    пользователи с фильтром роли).
 * 2. Перекрёстные ссылки: матрица → карточка роли (имя роли в заголовке колонки),
 *    карточка → матрица (?group=).
 * 3. Пересечения ролей: в карточке — «выдача вместе с … → ограничение …», в матрице —
 *    подсказка при выданной выгрузке, в «Моих правах» — подсветка; одной роли —
 *    «пересечений нет».
 * 4. «Мои права» — сотруднику упрощённо (без описаний), администратору развёрнуто
 *    (с описаниями); вход — пункт меню профиля (клик на аватар), пункта в меню нет (Н11).
 * Мир — сид; входы — диплинками приёмки (П6).
 */
test.describe('access-role-cards', () => {
  test('список ролей → карточка роли: состав, группы прав с числом-ссылкой, пользователи', async ({ page }) => {
    await page.goto('/#/login?as=admin@itgri.ru&role=admin&redirect=%2Fadmin%2Froles')
    const roles = new RolesPage(page)
    await roles.rolesPanel.getByTestId('roles-table').waitFor()

    // строки — роли системы, у роли-триггера пересечения значком
    await expect(roles.rolesPanel.getByTestId('role-open-line-manager')).toBeVisible()
    await expect(roles.intersectionsIcon('line-manager')).toBeVisible()
    await expect(roles.roleUsers('line-manager')).toBeVisible()

    await roles.openRole('line-manager')
    // карточка: описание, состав словами, группы с числом
    await expect(roles.card.getByTestId('role-card-description')).toContainText('Линейный руководитель')
    await expect(roles.card.getByTestId('role-card-permissions')).toContainText('Список сотрудников')
    await expect(roles.groupCount('Персонал')).toBeVisible()
    // открытые разделы меню — тот же маппинг, что строит меню
    await expect(roles.card.getByTestId('role-card-sections')).toContainText('Организация → Сотрудники')
    // пересечение: выдача вместе с … → ограничение
    await expect(roles.card.getByTestId('role-card-intersections'))
      .toContainText('Выдача вместе с любой другой ролью')
  })

  test('перекрёстные ссылки: матрица ↔ карточка роли, число-сводка группы → матрица с фильтром', async ({ page }) => {
    await page.goto('/#/login?as=admin@itgri.ru&role=admin&redirect=%2Fadmin%2Froles%2Fcto')
    const roles = new RolesPage(page)
    await roles.card.getByTestId('role-card-title').waitFor()
    await expect(roles.card.getByTestId('role-card-title')).toHaveText('технический директор')

    // число группы → матрица с фильтром группы (Т5)
    await roles.groupCount('Персонал').click()
    const rights = new AdminRightsPage(page)
    await rights.matrix.waitFor()
    await expect(page).toHaveURL(/\/admin\/rights\?group=/)

    // имя роли в заголовке колонки матрицы — ссылка на карточку (Н5)
    await rights.rightsPanel.getByTestId('role-card-link-cto').click()
    await expect(roles.card.getByTestId('role-card-title')).toHaveText('технический директор')
  })

  test('«Мои права» сотрудника: роль, разделы ссылками, одной роли — «пересечений нет»', async ({ page }) => {
    const mine = new MyRightsPage(page)
    await mine.gotoByDeepLink(USERS.employee.email, USERS.employee.role)
    // роль полным словом с описанием
    await expect(page.getByTestId('my-rights-roles')).toContainText('сотрудник')
    // действия словами
    await expect(mine.right('ROLE_V_EMPLOYEE_SUBORDINATE')).toBeVisible()
    // одна роль — строка «пересечений нет»
    await expect(mine.noIntersections()).toBeVisible()
    // упрощённый вид: описания прав не выводятся
    await expect(mine.right('ROLE_R_STAFF')).not.toContainText('Раздел «Сотрудники»')
  })

  test('«Мои права» администратора: развёрнутый список с описаниями', async ({ page }) => {
    const mine = new MyRightsPage(page)
    await mine.gotoByDeepLink(USERS.admin.email, USERS.admin.role)
    await expect(mine.right('ROLE_U_SETTINGS')).toContainText('Настройки системы')
    // развёрнутый вид: описание каждого права — под названием, в той же строке
    await expect(mine.rightRow('ROLE_U_SETTINGS').locator('.perm-desc')).toContainText('матрица прав')
    // у админа одна роль — пересечений нет
    await expect(mine.noIntersections()).toBeVisible()
  })

  test('диплинк под другим пользователем в том же окне: «Мои права» перечитаны под нового', async ({ page }) => {
    // «вход заново в том же окне» (ACCEPTANCE-DEEP-LINKS.md): адрес раздела тот же —
    // раздел монтируется заново (live 22.12: админ открывал ссылку после сотрудника
    // и видел права сотрудника)
    const mine = new MyRightsPage(page)
    await mine.gotoByDeepLink(USERS.employee.email, USERS.employee.role)
    await expect(page.getByTestId('my-rights-roles')).toContainText('сотрудник')
    const reloaded = page.waitForResponse((r) => r.url().includes('/auth/my-rights'))
    await mine.gotoByDeepLink(USERS.admin.email, USERS.admin.role)
    expect((await reloaded).status(), 'права перечитаны под нового пользователя').toBe(200)
    await expect(page.getByTestId('my-rights-roles')).toContainText('админ')
    await expect(mine.right('ROLE_U_SETTINGS')).toContainText('Настройки системы')
  })

  test('«Мои права» — вход из меню профиля (клик на аватар), пункта в левом меню нет (Н11)', async ({ page }) => {
    const mine = new MyRightsPage(page)
    await mine.gotoFromHeader(USERS.employee.email, USERS.employee.role)
    await expect(page).toHaveURL(/\/my-rights/)
    // страница не занимает пункт левого меню
    await page.getByTestId('main-menu').waitFor()
    await expect(page.getByTestId('main-menu')).not.toContainText('Мои права')
  })

  test('матрица: подсказка пересечения при выданной выгрузке роли-триггера', async ({ page }) => {
    await page.goto('/#/login?as=admin@itgri.ru&role=admin&redirect=%2Fadmin%2Frights')
    const rights = new AdminRightsPage(page)
    await rights.matrix.waitFor()
    // line-manager по сиду имеет ROLE_EXPORT_CYCLE_STATS — подсказка на виду: словами
    // матрицы — какие роли-колонки касаются, пример, «Касается» (заказчик 23.12: «Матрица
    // прав — подсказка пересечения. Если честно, не понял»)
    const hint = rights.rightsPanel.getByTestId('rights-intersection-hint')
    await expect(hint).toContainText('выгрузка — только по своим подчинённым')
    await expect(hint).toContainText('линейный руководитель')
    await expect(hint).toContainText('Пример:')
    await expect(hint).toContainText('Где действует:')
  })
})

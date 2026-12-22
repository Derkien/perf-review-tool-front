import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// «Мои права» (change access-role-cards): роль с описанием, открытые разделы —
// ссылки (тот же мок SYSTEM_MENU, что строит меню), действия словами по группам,
// пересечения ролей подсвечены, для одной роли — «пересечений нет»; администратору —
// развёрнутый список с описаниями, сотруднику — упрощённый.

const pushMock = vi.hoisted(() => vi.fn())

vi.mock('../src/api/endpoints', () => ({
  authApi: { myRights: vi.fn() },
  adminApi: {},
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0 })) },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => ({ path: '/my-rights', params: {}, query: {} }),
  RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] },
}))

config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.stubs = { ...config.global.stubs,
  RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }
config.global.config.warnHandler = () => undefined

import MyRightsView from '../src/views/MyRightsView.vue'
import { authApi } from '../src/api/endpoints'

const myRights = vi.mocked(authApi.myRights)

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

const EMPLOYEE = {
  roles: [{ code: 'employee', description: 'Рядовой сотрудник: свой профиль, селф-ревью.' }],
  is_superuser: false,
  permissions: [
    { code: 'ROLE_R_STAFF', title: 'Список сотрудников', group: 'Персонал',
      description: 'Виден перечень команды с кадровыми данными.' },
    { code: 'ROLE_V_EMPLOYEE_SUBORDINATE', title: 'Карточка своих подчинённых', group: 'Персонал',
      description: 'Полная карточка своих и самого себя.' },
  ],
  intersections: [],
}

beforeEach(() => {
  vi.clearAllMocks()
})

async function mountView() {
  const w = mount(MyRightsView, {
    global: { directives: { tooltip: {} } },
  })
  await settle()
  return w
}

describe('MyRightsView', () => {
  it('сотруднику — упрощённо: роль с описанием, действия без описаний, разделы ссылками', async () => {
    myRights.mockResolvedValue(EMPLOYEE)
    const w = await mountView()
    // роль — полным словом с описанием
    const roles = w.find('[data-testid="my-rights-roles"]')
    expect(roles.text()).toContain('сотрудник')
    expect(roles.text()).toContain('Рядовой сотрудник')
    // действия — названиями, без описаний (упрощённый вид)
    expect(w.find('[data-testid="my-right-ROLE_R_STAFF"]').text()).toContain('Список сотрудников')
    expect(w.find('[data-testid="my-right-ROLE_R_STAFF"]').text())
      .not.toContain('Виден перечень команды')
    // открытые разделы — тот же маппинг, что строит меню: ссылка в «Сотрудники»
    const sections = w.find('[data-testid="my-rights-sections"]')
    expect(sections.text()).toContain('Организация → Сотрудники')
    expect(sections.find('a').attributes('href')).toBe('/staff')
    // одна роль — пересечений нет
    expect(w.find('[data-testid="my-rights-no-intersections"]').exists()).toBe(true)
    expect(w.find('[data-testid="my-rights-intersections"]').exists()).toBe(false)
  })

  it('пересечения ролей — с подсветкой (order:78)', async () => {
    myRights.mockResolvedValue({
      ...EMPLOYEE,
      roles: [{ code: 'line-manager', description: 'Линейный руководитель.' },
              { code: 'cto', description: 'Технический директор.' }],
      intersections: [{ key: 'manager-export-scope', trigger_roles: ['line-manager'],
        with_any_other: true, part: 'trigger',
        restriction: 'Выгрузка ограничена подчинёнными руководителя.',
        applies_to: 'Все выгрузки XLSX' }],
    })
    const w = await mountView()
    const box = w.find('[data-testid="my-rights-intersections"]')
    expect(box.exists()).toBe(true)
    expect(box.text()).toContain('Выгрузка ограничена подчинёнными руководителя.')
    expect(box.text()).toContain('Все выгрузки XLSX')
    expect(w.find('[data-testid="my-rights-no-intersections"]').exists()).toBe(false)
  })

  it('администратору — развёрнутый список: весь каталог с описаниями', async () => {
    myRights.mockResolvedValue({
      roles: [{ code: 'admin', description: 'Неявный суперпользователь: все права.' }],
      is_superuser: true,
      permissions: [
        { code: 'ROLE_R_USERS', title: 'Список пользователей', group: 'Администрирование',
          description: 'Просмотр учётных записей и их ролей.' },
        { code: 'ROLE_U_SETTINGS', title: 'Настройки системы', group: 'Администрирование',
          description: 'Все системные настройки.' },
      ],
      intersections: [],
    })
    const w = await mountView()
    const items = w.findAll('[data-testid="my-right-ROLE_R_USERS"]')
    expect(items.length).toBe(1)
    // развёрнутый вид: описание права видно рядом с названием
    const row = w.find('[data-testid="my-right-ROLE_R_USERS"]').element.parentElement as HTMLElement
    expect(row.textContent).toContain('Просмотр учётных записей')
    // группы каталога — заголовками
    expect(w.text()).toContain('Администрирование')
  })

  it('пустое состояние честно называет, что прав нет', async () => {
    myRights.mockResolvedValue({
      roles: [{ code: 'employee', description: '' }],
      is_superuser: false, permissions: [], intersections: [],
    })
    const w = await mountView()
    expect(w.find('[data-testid="my-rights-empty"]').exists()).toBe(true)
  })

  it('«Обновить» перечитывает права', async () => {
    myRights.mockResolvedValue(EMPLOYEE)
    const w = await mountView()
    expect(myRights).toHaveBeenCalledTimes(1)
    await w.find('[data-testid="my-rights-refresh"]').trigger('click')
    await settle()
    expect(myRights).toHaveBeenCalledTimes(2)
  })
})

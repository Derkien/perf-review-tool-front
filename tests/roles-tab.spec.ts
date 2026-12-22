import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Вкладка «Роли» и карточка роли (change access-role-cards): список → карточка (К1),
// перекрёстные ссылки (Н5) — карточки из матрицы, пользователи роли (Ф2: ссылка
// только с правом чтения), матрица с фильтром группы (Т5), пересечения ролей
// с подсветкой (order:78).

const pushMock = vi.hoisted(() => vi.fn())

vi.mock('../src/api/endpoints', () => ({
  adminApi: { roles: vi.fn(), roleComposition: vi.fn() },
  authApi: {},
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => ({ path: '/admin/roles', params: { section: 'roles' }, query: {} }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.stubs = { ...config.global.stubs,
  RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }
config.global.config.warnHandler = () => undefined

import RolesTab from '../src/components/RolesTab.vue'
import RoleCard from '../src/components/RoleCard.vue'
import { adminApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

const roles = vi.mocked(adminApi.roles)
const roleComposition = vi.mocked(adminApi.roleComposition)

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

const ROLES = {
  superuser_role: 'admin',
  roles: [
    { code: 'line-manager', description: 'Линейный руководитель: команда целиком.',
      users_count: 3, permissions_count: 16,
      intersections: [{ key: 'manager-export-scope', trigger_roles: ['line-manager'],
        with_any_other: true, restriction: 'Выгрузка ограничена подчинёнными.',
        applies_to: 'Все выгрузки XLSX', part: 'trigger' as const }] },
    { code: 'employee', description: 'Рядовой сотрудник.', users_count: 40,
      permissions_count: 2, intersections: [{ key: 'manager-export-scope',
        trigger_roles: ['line-manager'], with_any_other: true,
        restriction: 'Выгрузка ограничена подчинёнными.',
        applies_to: 'Все выгрузки XLSX', part: 'other' as const }] },
  ],
}

const LINE_CARD = {
  role: 'line-manager',
  description: 'Линейный руководитель: команда целиком.',
  is_superuser: false,
  users_count: 3,
  permissions: [
    { code: 'ROLE_R_STAFF', title: 'Список сотрудников', group: 'Персонал',
      description: 'Виден перечень команды с кадровыми данными.' },
    { code: 'ROLE_EXPORT_CYCLE_STATS', title: 'Экспорт статистики цикла', group: 'Импорт и экспорт',
      description: 'Выгрузка сводной статистики цикла.' },
  ],
  intersections: [{ key: 'manager-export-scope', trigger_roles: ['line-manager'],
    with_any_other: true, restriction: 'Выгрузка ограничена подчинёнными.',
    applies_to: 'Все выгрузки XLSX', part: 'trigger' as const }],
}

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  // право чтения пользователей по умолчанию: ссылки «Пользователей: N» активны
  useAuth().me = { id: 1, email: 'admin@example.com', full_name: 'Админ', role: 'admin',
                   permissions: ['ROLE_R_USERS'] } as never
})

describe('RolesTab — список ролей', () => {
  it('строки-роли со ссылками на карточку, пользователей и числом прав', async () => {
    roles.mockResolvedValue(ROLES)
    const w = mount(RolesTab, { props: { roleCode: '' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    expect(w.find('[data-testid="role-open-line-manager"]').attributes('href'))
      .toBe('/admin/roles/line-manager')
    expect(w.find('[data-testid="role-users-line-manager"]').attributes('href'))
      .toBe('/admin/users?role=line-manager')
    expect(w.find('[data-testid="role-perms-line-manager"]').text()).toBe('16')
    // пересечения — значком с подсказкой
    expect(w.find('[data-testid="role-intersections-line-manager"]').exists()).toBe(true)
    // поиск по роли
    await w.find('[data-testid="filter-role-q"]').setValue('рядовой')
    expect(w.text()).not.toContain('Линейный руководитель')
    expect(w.text()).toContain('Рядовой сотрудник')
  })

  it('без права чтения пользователей — число без ссылки (Ф2)', async () => {
    useAuth().me = { id: 1, email: 'admin@example.com', full_name: 'Админ', role: 'admin',
                     permissions: [] } as never
    roles.mockResolvedValue(ROLES)
    const w = mount(RolesTab, { props: { roleCode: '' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    const cell = w.find('[data-testid="role-users-line-manager"]')
    expect(cell.text()).toBe('3')
    expect(cell.find('a').exists()).toBe(false)
    expect(cell.element.tagName).not.toBe('A')
  })
})

describe('RoleCard — карточка роли', () => {
  it('состав роли: группы прав с числом-ссылкой на матрицу, разделы меню, пользователи', async () => {
    roleComposition.mockResolvedValue(LINE_CARD)
    const w = mount(RoleCard, { props: { roleCode: 'line-manager' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    expect(w.find('[data-testid="role-card-title"]').text()).toBe('линейный руководитель')
    expect(w.find('[data-testid="role-card-users"]').attributes('href'))
      .toBe('/admin/users?role=line-manager')
    // группы каталога с числом — ссылка на матрицу с фильтром группы (Т5)
    expect(w.find('[data-testid="role-card-group-Персонал"]').attributes('href'))
      .toBe('/admin/rights?group=Персонал')
    expect(w.find('[data-testid="role-card-group-Персонал"]').text()).toBe('1')
    // права словами
    expect(w.find('[data-testid="role-perm-ROLE_R_STAFF"]').text()).toContain('Список сотрудников')
    // открытые разделы — тот же маппинг, что строит меню
    expect(w.find('[data-testid="role-card-sections"]').text()).toContain('Организация → Сотрудники')
  })

  it('пересечение роли-триггера: «выдача вместе с любой другой ролью» с подсветкой', async () => {
    roleComposition.mockResolvedValue(LINE_CARD)
    const w = mount(RoleCard, { props: { roleCode: 'line-manager' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    const box = w.find('[data-testid="role-card-intersections"]')
    expect(box.text()).toContain('Выдача вместе с любой другой ролью')
    expect(box.text()).toContain('Выгрузка ограничена подчинёнными.')
    expect(box.text()).toContain('Все выгрузки XLSX')
  })

  it('у прочей роли ограничение показано в паре с триггером', async () => {
    roleComposition.mockResolvedValue({ ...LINE_CARD, role: 'cto',
      intersections: [{ key: 'manager-export-scope', trigger_roles: ['line-manager'],
        with_any_other: true, restriction: 'Выгрузка ограничена подчинёнными.',
        applies_to: 'Все выгрузки XLSX', part: 'other' as const }] })
    const w = mount(RoleCard, { props: { roleCode: 'cto' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    expect(w.find('[data-testid="role-card-intersections"]').text())
      .toContain('Выдача вместе с «линейный руководитель»')
  })

  it('админ: суперпользователь — весь каталог неявно, групп нет', async () => {
    roleComposition.mockResolvedValue({ ...LINE_CARD, role: 'admin', is_superuser: true,
      users_count: 1, permissions: [], intersections: [] })
    const w = mount(RoleCard, { props: { roleCode: 'admin' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    expect(w.find('[data-testid="role-card-meta"]').text()).toContain('Прав: все')
    expect(w.text()).toContain('суперпользователь')
    expect(w.find('[data-testid="role-card-group-Персонал"]').exists()).toBe(false)
  })

  it('страница называет себя для крошки (usePageLabel)', async () => {
    roleComposition.mockResolvedValue(LINE_CARD)
    mount(RoleCard, { props: { roleCode: 'line-manager' },
      global: { directives: { tooltip: { mounted: () => undefined } } } })
    await settle()
    // pageLabel — общий ref, читаем через композицию другого компонента нельзя;
    // проверяем через хранилище ref напрямую
    const { pageLabel } = await import('../src/composables/usePageLabel')
    expect(pageLabel.value).toMatchObject({ path: '/admin/roles', label: 'линейный руководитель' })
  })
})

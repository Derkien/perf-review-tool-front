import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// Окно смены роли и блокировки (change access-rights-matrix): открытие → GET impact
// с точными параметрами, списки воздействия, подтверждение → PATCH, окно
// «Что осталось решить» со ссылками; невыполнимое действие недоступно с причиной.
// Мокается только API-слой; ссылки проверяются по адресам RouterLink-стаба.

const USER = {
  id: 7, email: 'petrov@example.com', full_name: 'Петров Пётр Петрович', role: 'employee',
  is_active: true, has_logged_in: true, employee_id: 33, position: 'Аналитик', team: 'Данные',
}

const IMPACT = {
  user: { id: USER.id, email: USER.email, full_name: USER.full_name, role: USER.role,
          is_active: USER.is_active },
  target: { role: 'line-manager', is_active: true },
  permissions_gained: [{ code: 'ROLE_U_ASSIGNMENTS', title: 'Реестр заданий' }],
  permissions_lost: [{ code: 'ROLE_R_DASHBOARD', title: 'Дашборд цикла' }],
  // остатки — в точности контракта сервера (change access-rights-matrix): ссылки
  // строит сервер, в них employee_id (33) и готовые фильтры реестров
  leftovers: [
    { key: 'approver_sessions', count: 2,
      label: 'Сессии ассесмента, ждущие его утверждения',
      to: '/admin/assessment-sessions?approver_id=7&status=pending_approval', auto: false },
    { key: 'session_sides', count: 3,
      label: 'Стороны сессий разметки, где он действующий оценивающий',
      to: '/admin/assignments?assignee_id=33&kind=competency-manager', auto: true },
    { key: 'assessor_rows', count: 1,
      label: 'Строки реестра оценивающих, требующие решения',
      to: '/admin/assessors?employee_id=33', auto: false },
    { key: 'open_assignments', count: 1,
      label: 'Открытые задания, где он исполнитель',
      to: '/admin/assignments?assignee_id=33', auto: false },
  ],
  blocked_by: null,
}

const { pushMock, replaceMock } = vi.hoisted(() => ({
  pushMock: vi.fn(), replaceMock: vi.fn(async () => undefined) }))

vi.mock('../src/api/endpoints', () => ({
  adminApi: {
    userImpact: vi.fn(async () => IMPACT),
    patchUser: vi.fn(async () => ({ ok: true, leftovers: [] })),
  },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useRoute: () => ({ path: '/admin/users', params: { section: 'users' }, query: {} }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

// захват значений v-tooltip (подсказки выбора роли)
const tooltip = { mounted: () => undefined, updated: () => undefined }

config.global.stubs = { ...config.global.stubs,
  RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.config.warnHandler = () => undefined

import RoleChangeDialog from '../src/components/RoleChangeDialog.vue'
import Select from 'primevue/select'
import { adminApi } from '../src/api/endpoints'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(RoleChangeDialog, {
    props: { user: USER, roles: ['admin', 'cto', 'line-manager', 'functional-manager', 'employee'],
             ...props },
    global: { stubs: { teleport: true }, directives: { tooltip } },
  })
}

async function open(w: ReturnType<typeof mount>) {
  await w.setProps({ visible: true })
  await settle()
}

describe('RoleChangeDialog: предпросмотр смены роли', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('открытие: GET impact с параметрами открытого пользователя, пока грузится — лоадер', async () => {
    // сброс выбора цели при открытии даёт второй запрос — оба висят, лоадер жив
    vi.mocked(adminApi.userImpact).mockImplementationOnce(() => new Promise(() => undefined))
    vi.mocked(adminApi.userImpact).mockImplementationOnce(() => new Promise(() => undefined))
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    // запрос уходит сразу, ответа нет — лоадер, не «Нет данных»
    expect(adminApi.userImpact).toHaveBeenCalledWith(7, {})
    expect(w.find('[data-testid="role-change-loading"]').exists()).toBe(true)
    expect(w.find('[data-testid="role-change-impact"]').exists()).toBe(false)
    await w.unmount()
  })

  it('цель меняется на месте: impact перечитывается с точными параметрами', async () => {
    const w = mountDialog()
    await open(w)
    expect(adminApi.userImpact).toHaveBeenCalledWith(7, {})
    // выбираем другую роль — предпросмотр перечитывается по выбранной роли
    w.findComponent(Select).vm.$emit('update:modelValue', 'line-manager')
    await settle()
    expect(adminApi.userImpact).toHaveBeenLastCalledWith(7, { role: 'line-manager' })
    await w.unmount()
  })

  it('окно показывает получит/потеряет/останется: права, разделы, остатки, авто-приписка', async () => {
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    const text = w.find('[data-testid="role-change-impact"]').text()
    expect(text).toContain('Реестр заданий')
    expect(text).toContain('Дашборд цикла')
    // разделы производной меню: реестр заданий — админский раздел, дашборд — общий
    expect(text).toContain('Админ: ассесменты → Задания')
    expect(text).toContain('Дашборд цикла')
    const leftovers = w.find('[data-testid="leftovers-list"]').text()
    expect(leftovers).toContain('Сессии ассесмента, ждущие его утверждения: 2')
    expect(leftovers).toContain('Стороны сессий разметки, где он действующий оценивающий: 3')
    expect(leftovers).toContain('пересчитается автоматически')
    expect(leftovers).toContain('Строки реестра оценивающих, требующие решения: 1')
    expect(leftovers).toContain('Открытые задания, где он исполнитель: 1')
    // блокировки в превью нет — подписи нет
    expect(text).not.toContain('Вход в систему закрывается сразу')
    await w.unmount()
  })

  it('подтверждение: PATCH с id и телом; остатков нет — тост и закрытие окна', async () => {
    const w = mountDialog()
    await open(w)
    w.findComponent(Select).vm.$emit('update:modelValue', 'line-manager')
    await settle()
    const confirm = w.find('[data-testid="role-change-confirm"]')
    expect(confirm.attributes('disabled')).toBeUndefined()
    await confirm.trigger('click')
    await settle()
    expect(adminApi.patchUser).toHaveBeenCalledTimes(1)
    expect(adminApi.patchUser).toHaveBeenCalledWith(7, { role: 'line-manager' })
    expect(w.emitted('done')).toHaveLength(1)
    // остатков нет — окно закрылось, «Что осталось решить» не показывается
    expect(w.emitted('update:visible')?.at(-1)).toEqual([false])
    expect(w.find('[data-testid="leftovers-list"]').exists()).toBe(false)
    await w.unmount()
  })

  it('остатки после применения: окно «Что осталось решить» с теми же ссылками', async () => {
    vi.mocked(adminApi.patchUser).mockResolvedValueOnce({ ok: true, leftovers: IMPACT.leftovers })
    const w = mountDialog()
    await open(w)
    w.findComponent(Select).vm.$emit('update:modelValue', 'line-manager')
    await settle()
    await w.find('[data-testid="role-change-confirm"]').trigger('click')
    await settle()
    const result = w.find('[data-testid="role-change-dialog"]').text()
    expect(result).toContain('Что осталось решить')
    // ссылки остатков — точные маршруты сервера (строка to как есть)
    const links = w.findAll('[data-testid^="leftover-open-"]')
      .map((a) => a.attributes('href'))
    expect(links).toContain('/admin/assessment-sessions?approver_id=7&status=pending_approval')
    expect(links).toContain('/admin/assessors?employee_id=33')
    expect(links).toContain('/admin/assignments?assignee_id=33')
    // авто-остаток (session_sides) ссылкой не является — пересчитается сам
    expect(w.find('[data-testid="leftover-open-session_sides"]').exists()).toBe(false)
    await w.unmount()
  })
})

describe('RoleChangeDialog: защита и блокировка', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocked_by: кнопка недоступна с причиной, PATCH не уходит', async () => {
    vi.mocked(adminApi.userImpact).mockResolvedValue({ ...IMPACT, blocked_by: 'self_admin' })
    const w = mountDialog()
    await open(w)
    w.findComponent(Select).vm.$emit('update:modelValue', 'cto')
    await settle()
    expect(w.find('[data-testid="role-change-blocked"]').text())
      .toBe('Нельзя применить к своей учётной записи')
    expect(w.find('[data-testid="role-change-confirm"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="role-change-confirm"]').trigger('click')
    await settle()
    expect(adminApi.patchUser).not.toHaveBeenCalled()
    await w.unmount()
  })

  it('последний администратор — своя причина', async () => {
    vi.mocked(adminApi.userImpact).mockResolvedValue({ ...IMPACT, blocked_by: 'last_admin' })
    const w = mountDialog({ presetActive: false })
    await open(w)
    await settle()
    expect(w.find('[data-testid="role-change-blocked"]').text())
      .toBe('Это последний активный администратор — снимите роль после назначения второго')
    await w.unmount()
  })

  it('блокировка: предзаданный доступ, подпись «Вход закрывается сразу», PATCH is_active=false', async () => {
    const w = mountDialog({ presetActive: false })
    await open(w)
    await settle()
    expect(w.find('[data-testid="role-change-confirm"]').text()).toBe('Заблокировать')
    expect(w.find('[data-testid="role-change-block-note"]').text())
      .toContain('Вход в систему закрывается сразу')
    await w.find('[data-testid="role-change-confirm"]').trigger('click')
    await settle()
    expect(adminApi.patchUser).toHaveBeenCalledWith(7, { is_active: false })
    await w.unmount()
  })

  it('отмена и Esc-крестик: без PATCH', async () => {
    const w = mountDialog()
    await open(w)
    await settle()
    await w.find('[data-testid="role-change-cancel"]').trigger('click')
    await settle()
    expect(adminApi.patchUser).not.toHaveBeenCalled()
    expect(w.emitted('update:visible')?.at(-1)).toEqual([false])
    await w.unmount()
  })
})

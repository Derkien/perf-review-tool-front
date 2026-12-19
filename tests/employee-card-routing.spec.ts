import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { createPinia, setActivePinia } from 'pinia'
import { staffApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import EmployeeCardView from '../src/views/EmployeeCardView.vue'

// адрес — реактивный, как настоящий route: компонент карточки реиспользуется
// при переходе сотрудник → сотрудник, правило читает адрес и после монтирования
const { routeMock, replaceMock, pushMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({
      params: {} as Record<string, string | undefined>,
      query: {} as Record<string, string | undefined>,
    }),
    replaceMock: vi.fn(),
    pushMock: vi.fn(),
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => routeMock,
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}))
vi.mock('../src/api/endpoints', () => ({
  reviewsApi: { publicSettings: vi.fn(async () => ({})), cycles: vi.fn(async () => []) },
  staffApi: { card: vi.fn(async () => ({ full_name: 'Тестов Т.Т.', permissions: {} })) },
  assignmentsApi: { mine: vi.fn(async () => []) },
}))

let wrapper: ReturnType<typeof shallowMount> | undefined

/** профиль — PrimeVue Card с именованными слотами: стаб рисует их содержимое (по умолчанию
 *  стаб — только default-слот, профиль оставался пустым) */
const CardStub = defineComponent({
  setup: (_, { slots }) => () => h('div', { 'data-testid': 'card' },
    [slots.title?.(), slots.content?.(), slots.footer?.(), slots.default?.()]),
})

function openAt(path: string, role?: string) {
  const [params, query] = path.split('?')
  // /staff/{id}/{tab}?… — hash-режим без ведущего слэша в params
  const [, , id, tab] = params.split('/')
  routeMock.params = { id, tab }
  // в адресах теста один параметр — session=N
  const [key, value] = (query ?? '').split('=')
  routeMock.query = key ? { [key]: value } : {}
  // хранилище auth — действию администратора «Заменить во всех местах»: роль задаёт тест
  const pinia = createPinia()
  setActivePinia(pinia)
  if (role) {
    useAuth().me = { id: 1, email: 'admin@itgri.ru', full_name: 'Админ', role, roles: [role],
      permissions: [] } as never
  }
  wrapper = shallowMount(EmployeeCardView, {
    global: {
      // карточка берёт useToast при создании — без сервиса PrimeVue падает
      plugins: [PrimeVue, ToastService, pinia],
      // тултип — глобальная директив приложения (main.ts); здесь не нужна
      directives: { tooltip: {} },
      stubs: { RouterLink: true, teleport: true, Card: CardStub },
      // стабы рисуют слоты: вкладки-стабы внутри стаба TabList видны тестам прав
      renderStubDefaultSlot: true,
    },
  })
}

beforeEach(() => { replaceMock.mockClear() })
afterEach(() => { wrapper?.unmount(); wrapper = undefined })

describe('карточка сотрудника: ссылка на сессию открывает «Компетенции»', () => {
  it('?session=N без вкладки — карточка встаёт на «Компетенции» (плашка сессии там)',
    async () => {
      openAt('/staff/5?session=7')
      expect(replaceMock).toHaveBeenCalledWith('/staff/5/comp?session=7')
    })

  it('на «Компетенциях» с тем же параметром адрес не переписывается', () => {
    openAt('/staff/5/comp?session=7')
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('без параметра сессии карточка открывается как обычно', () => {
    openAt('/staff/5')
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('переход к другому сотруднику с той же сессией в адресе — тоже на «Компетенции»',
    async () => {
      openAt('/staff/9/comp?session=5')
      expect(replaceMock).not.toHaveBeenCalled()
      routeMock.params = { id: '5', tab: undefined }
      await nextTick()
      expect(replaceMock).toHaveBeenCalledWith('/staff/5/comp?session=5')
    })
})

/** вкладки карточки — по value компонентов Tab (в shallowMount они стабы) */
function tabValues(): (string | undefined)[] {
  return wrapper!.findAll('tab-stub').map((t) => t.attributes('value'))
}

describe('вкладка «Ревью» — по праву на результат ревью (permissions.review)', () => {
  it('без права (исполнитель по разрешению с ролью employee) вкладки нет — результат и не запрашивается',
    async () => {
      vi.mocked(staffApi.card).mockResolvedValueOnce(
        { full_name: 'Тестов Т.Т.', permissions: { profile: true, review: false } } as never)
      openAt('/staff/5/comp')
      await flushPromises()
      expect(tabValues()).toEqual(['overview', 'comp'])
    })

  it('с правом (свой профиль или держатель права на результаты) — вкладка на месте', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { full_name: 'Тестов Т.Т.', permissions: { review: true } } as never)
    openAt('/staff/5/comp')
    await flushPromises()
    expect(tabValues()).toContain('review')
  })
})

describe('вкладка «Обзор» — по праву просмотра профиля (permissions.profile)', () => {
  it('исполнителю без права роли вкладки нет, карточка открывается на «Компетенциях»', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { full_name: 'Тестов Т.Т.', permissions: { profile: false } } as never)
    openAt('/staff/5')
    await flushPromises()
    expect(replaceMock).toHaveBeenCalledWith('/staff/5/comp')
    expect(tabValues()).toEqual(['comp'])
  })

  it('на «Компетенциях» адрес не переписывается', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { full_name: 'Тестов Т.Т.', permissions: { profile: false } } as never)
    openAt('/staff/5/comp?session=7')
    await flushPromises()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('с правом профиля вкладка «Обзор» на месте', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { full_name: 'Тестов Т.Т.', permissions: { profile: true } } as never)
    openAt('/staff/5')
    await flushPromises()
    expect(replaceMock).not.toHaveBeenCalled()
    expect(tabValues()).toContain('overview')
  })
})

describe('«Заменить во всех местах» — действие администратора на «Обзоре»', () => {
  // change external-hr-events: процедура по сотруднику до прихода кадра; сервер пускает
  // только суперпользователя — кнопка тоже только его роли
  it('без роли администратора действия нет', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { full_name: 'Тестов Т.Т.', permissions: { profile: true } } as never)
    openAt('/staff/5', 'employee')
    await flushPromises()
    expect(wrapper!.find('[data-testid="employee-replace"]').exists()).toBe(false)
  })

  it('администратору — кнопка; клик открывает окно замены этого сотрудника', async () => {
    vi.mocked(staffApi.card).mockResolvedValueOnce(
      { id: 5, full_name: 'Тестов Т.Т.', permissions: { profile: true } } as never)
    openAt('/staff/5', 'admin')
    await flushPromises()
    expect(wrapper!.find('[data-testid="employee-replace"]').exists()).toBe(true)
    await wrapper!.find('[data-testid="employee-replace"]').trigger('click')
    const dialog = wrapper!.findComponent({ name: 'EmployeeReplaceDialog' })
    expect(dialog.props('visible')).toBe(true)
    expect(dialog.props('employee')).toEqual({ id: 5, full_name: 'Тестов Т.Т.' })
  })
})

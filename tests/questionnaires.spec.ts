import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

// Анкеты ассесментов — отдельный раздел (приёмка 23.12: «отдельно сотрудники, отдельно
// анкеты ассесментов»): обзор руководителя — подчинённые, админу — все; на странице
// «Сотрудники» их больше нет. Мокается только API-слой.
vi.mock('../src/api/endpoints', () => ({
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS), questionnaires: vi.fn(async () => []) },
  reviewsApi: { cycles: vi.fn(async () => []) },
  trackAction: vi.fn(),
  staffApi: { orgUnits: vi.fn(async () => []) },
  positionsApi: { list: vi.fn(async () => []) },
  amtApi: { codes: vi.fn(async () => []) },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(async () => undefined), replace: vi.fn(async () => undefined) }),
  useRoute: () => ({ path: '/questionnaires', query: {} }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.stubs = { ...config.global.stubs, RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }

import QuestionnairesView from '../src/views/QuestionnairesView.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import { competenciesApi, staffApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

const ANKETAS = [
  { session_id: 4, goal: 'baseline', deadline: '2026-12-23', status: 'open',
    employee: { id: 6, name: 'Дзюба Владимир', grade: 'Основной 1',
                functional_group: 'android', org_unit: 'Android' },
    sides: [
      { role: 'self', type_code: null, status: 'draft', covered: 0, total: 13, returned: false },
      { role: 'manager', type_code: 'hard', status: 'submitted', covered: 9, total: 9, returned: false },
      { role: 'manager', type_code: 'soft', status: 'draft', covered: 2, total: 4, returned: true },
    ] },
  { session_id: 5, goal: 'regular', deadline: '2026-12-23', status: 'pending_approval',
    employee: { id: 7, name: 'Бэкендов Борис', grade: 'Старший 1',
                functional_group: 'backend', org_unit: 'Backend' },
    sides: [{ role: 'self', type_code: null, status: 'submitted', covered: 1, total: 1,
              returned: false }] },
]

const UNITS = [
  { id: 1, parent_id: null, name: 'Разработка', kind: 'dept', path: 'Разработка',
    level: 1, employees: 0, employees_total: 2, head_employee_id: null, head_name: null,
    head_source: null },
  { id: 3, parent_id: 1, name: 'Backend', kind: 'group', path: 'Разработка / Backend',
    level: 2, employees: 1, employees_total: 1, head_employee_id: null, head_name: null,
    head_source: null },
  { id: 4, parent_id: 1, name: 'Android', kind: 'group', path: 'Разработка / Android',
    level: 2, employees: 1, employees_total: 1, head_employee_id: null, head_name: null,
    head_source: null },
]

function mountPage() {
  return mount(QuestionnairesView, { global: { stubs: { teleport: true } } })
}

function signIn(perms: string[], hasSubordinates: boolean) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 3, email: 'k@itgri.ru', full_name: 'K', role: 'line-manager',
    roles: ['line-manager'], permissions: perms, has_subordinates: hasSubordinates } as any
  return auth
}

describe('QuestionnairesView: анкеты ассесментов — отдельный раздел (приёмка 23.12)', () => {
  const wait = () => new Promise((r) => setTimeout(r, 20))
  beforeEach(() => {
    vi.clearAllMocks()
    ;(staffApi.orgUnits as ReturnType<typeof vi.fn>).mockResolvedValue(UNITS)
  })

  it('руководителю — стороны с полнотой; Т12: старт «Требует действий», остальные — выбором', async () => {
    signIn(['ROLE_R_STAFF'], true)
    ;(competenciesApi.questionnaires as ReturnType<typeof vi.fn>).mockResolvedValueOnce(ANKETAS)
    const w = mountPage()
    await wait()
    const table = w.find('[data-testid="questionnaires"]')
    expect(table.exists()).toBe(true)
    // Т12: по умолчанию «Требует действий» — сессии в работе; на утверждении скрыты
    expect((w.vm as unknown as { anketaState: string }).anketaState).toBe('todo')
    let text = table.text()
    // неподтверждённая сторона — «N из M» (и «возвращена»), подтверждённая — статус
    for (const expected of ['Оценка · hard', 'Оценка · soft', 'Дзюба Владимир', '0 из 13', '2 из 4',
                            'возвращена']) {
      expect(text).toContain(expected)
    }
    expect(text.match(/Подтверждена/g)?.length).toBe(1)  // hard Дзюбы
    expect(text).not.toContain('Бэкендов Борис')
    // все колонки с данными sortable, включая динамические «Оценка · тип»
    expect(table.findAll('th[data-p-sortable-column="true"]').map((c) => c.text().trim())).toEqual([
      'ФИО', 'Специализация', 'Грейд', 'Подразделение', 'Ассесмент', 'Самооценка',
      'Оценка · hard', 'Оценка · soft',
    ])
    ;(w.vm as unknown as { anketaState: string }).anketaState = 'approval'  // «на утверждении»
    await nextTick()
    text = table.text()
    expect(text).toContain('Бэкендов Борис')
    expect(text).toContain('на утверждении')
    expect(text).not.toContain('Дзюба Владимир')
    expect(text.match(/Подтверждена/g)?.length).toBe(1) // самооценка Бэкендова
    // снятие фильтра возвращает все строки
    ;(w.vm as unknown as { anketaState: string }).anketaState = 'all'
    await nextTick()
    expect(table.text()).toContain('Дзюба Владимир')
    w.unmount()
  })

  it('анкеты остаются строками команд внутри выбранного узла; корень — все', async () => {
    signIn(['ROLE_R_STAFF'], true)
    ;(competenciesApi.questionnaires as ReturnType<typeof vi.fn>).mockResolvedValue(ANKETAS)
    const w = mountPage()
    await wait()
    // «Все состояния» — проверяем именно дерево подразделений, не дефолт состояния
    ;(w.vm as unknown as { anketaState: string }).anketaState = 'all'
    await nextTick()
    const table = () => w.find('[data-testid="questionnaires"]').text()
    expect(table()).toContain('Дзюба Владимир')
    expect(table()).toContain('Бэкендов Борис')
    w.findComponent(OrgUnitTreeSelect).vm.$emit('update:modelValue', 4) // Android
    await wait()
    expect(table()).toContain('Дзюба Владимир')
    expect(table()).not.toContain('Бэкендов Борис')
    w.findComponent(OrgUnitTreeSelect).vm.$emit('update:modelValue', 1) // направление — обе команды
    await wait()
    expect(table()).toContain('Бэкендов Борис')
    w.unmount()
  })

  it('без подчинённых и права обзор закрыт: запроса нет, пустое состояние называет источник', async () => {
    signIn(['ROLE_R_STAFF'], false)
    const w = mountPage()
    await wait()
    expect(competenciesApi.questionnaires).not.toHaveBeenCalled()
    expect(w.find('[data-testid="questionnaires"]').text())
      .toContain('Анкет, требующих действий, нет')
    w.unmount()
  })
})

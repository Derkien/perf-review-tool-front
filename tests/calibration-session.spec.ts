import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// все пункты финализированы — карточка пака не грузится, страница лёгкая
const session = {
  id: 5, title: 'Сессия бэкенд', status: 'voting', host_user_id: 99,
  participant_ids: [1, 2], closed_at: null, close_summary: '',
  items: [{ item_id: 11, employee_id: 6, employee: 'Дзюба Владимир', grade: 'Основной 1',
            status: 'final', final_letter: 'B', borderline_flag: null, comment: 'ок' }],
}

vi.mock('../src/api/endpoints', () => ({
  calibrationApi: {
    detail: vi.fn(async () => session),
    pack: vi.fn(async () => ({})),
    analytics: vi.fn(async () => ({
      by_voter: [
        { voter: 'Лидеров Лид', voter_group: 'backend', votes: 5, flips: 1,
          own_avg: 3.2, others_avg: 3.0, bias: 0.2 },
        { voter: 'Другов Друг', voter_group: 'frontend', votes: 4, flips: 0,
          own_avg: null, others_avg: 2.5, bias: null },
      ],
    })),
  },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: { id: '5' } }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CalibrationSessionView from '../src/views/CalibrationSessionView.vue'
import { calibrationApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage(perms?: string[]) {
  setActivePinia(createPinia())
  if (perms) {
    const auth = useAuth()
    auth.me = {
      id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
      permissions: perms, has_subordinates: true,
    } as never
  }
  return mount(CalibrationSessionView, {
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
}

describe('CalibrationSessionView: «Аналитика голосований» (02-TABLES)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('таблица аналитики sortable по голосующему и числовым колонкам', async () => {
    const w = mountPage()
    await settle()
    const vm: any = w.vm
    vm.analytics = await calibrationApi.analytics('5')
    await settle()
    expect(vm.analytics.by_voter.length).toBe(2)
    expect(w.findAll('[data-testid="calibration-analytics"] th[data-p-sortable-column="true"]')
      .map((c) => c.text().trim()))
      .toEqual(['Голосующий', 'Направление', 'Голосов', 'Смен после вскрытия',
                'Средняя «своим»', 'Средняя «чужим»', 'Перекос'])
  })
})

// «Переходы» — история сессии окном переходов поверх страницы (D20): за правом аудита
describe('CalibrationSessionView: «Переходы» в шапке — за правом ROLE_R_AUDIT', () => {
  beforeEach(() => { vi.clearAllMocks(); useEntityTransitions().state.value = null })

  it('с правом — клик открывает окно переходов этой сессии (не страницу), без права — ссылки нет', async () => {
    const no = mountPage(['ROLE_U_CALIBRATION_HOST_ANY'])
    await settle()
    expect(no.find('[data-testid="calibration-session-transitions-link"]').exists()).toBe(false)
    no.unmount()
    const yes = mountPage(['ROLE_U_CALIBRATION_HOST_ANY', 'ROLE_R_AUDIT'])
    await settle()
    await yes.find('[data-testid="calibration-session-transitions-link"]').trigger('click')
    // синглтон окна получил именно эту сессию; адрес страницы не менялся
    expect(useEntityTransitions().state.value).toEqual({ entityType: 'calibration_session', entityId: 5 })
  })
})

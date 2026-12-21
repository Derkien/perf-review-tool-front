import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Проплаченность (приказ 21.12): одна шкала — рыночная вилка АМТ рядом с нашей,
// точка сотрудника, вывод словами «мы ниже/в рынке/выше рынка»; без маппинга —
// только наша вилка и честная пометка, рынок не подставляется (спека
// position-bands: «Маппинга нет — рынок не выдумывается»).
const { api } = vi.hoisted(() => ({
  api: { salaryHistory: vi.fn(async () => []) },
}))

vi.mock('../src/api/endpoints', () => ({
  staffApi: { salaryHistory: api.salaryHistory },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import BandBar from '../src/components/BandBar.vue'
import PayTab from '../src/components/PayTab.vue'

// каждый смонтированный компонент размонтируется после своего теста
enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
})

/** наша и рыночная вилки (service.employee_band_info): min/avg/max + тройка АМТ */
const BAND = {
  min: 150000, avg: 200000, max: 260000, effective_from: '2026-09-07',
  amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
}
const MARKET = {
  min: 150000, avg: 200000, max: 260000, effective_from: '2026-09-07',
  amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
  bonus_pct: 25,
}

const ADVICE = {
  zone: 'верхняя половина вилки', recommendation: 'повышать аккуратно',
  to_min_pct: 25, to_avg_pct: 10, to_max_pct: 5,
}

/** вердикт «мы vs рынок» приходит с сервера (vs_market) — клиент его только подписывает */
function mountBar(band: typeof BAND | null, market: typeof MARKET | null,
                  vsMarket: 'equal' | 'above' | 'below' | null = null) {
  return mount(BandBar, {
    props: {
      band, market, vsMarket, position: 0.6,
      salary: 180000, premiumPct: 0.2, bonus: 15000, salaryTotal: 231000, advice: ADVICE,
    },
  })
}

describe('BandBar — проплаченность «рынок vs мы»', () => {
  it('рыночная полка с ключом тройки и вердиктом «Мы в рынке»; наша вилка подписана MIN/AVG/MAX',
    async () => {
      const w = mountBar(BAND, MARKET, 'equal')
      // подпись рынка — код · уровень · квалификация
      expect(w.find('[data-testid="band-market-key"]').text())
        .toBe('79.315 · с3 · Инженер-разработчик')
      // вердикт словами, по средней (equal)
      expect(w.find('[data-testid="band-vs-market"]').text()).toBe('Мы в рынке')
      // рыночная полка со своими границами
      const heads = w.find('[data-testid="band-market"]').text()
      expect(heads).toContain('MIN')
      expect(heads).toContain('MAX')
      // наша вилка — своей шкалой
      expect(w.findAll('.track .zone').length).toBeGreaterThan(0)
      expect(w.find('.pin').exists()).toBe(true)
    })

  it('вердикт — с сервера: above — «Мы выше рынка», below — «Мы ниже рынка»; без поля — без вердикта',
    async () => {
      const above = mountBar({ ...BAND, avg: 230000 }, MARKET, 'above')
      expect(above.find('[data-testid="band-vs-market"]').text()).toBe('Мы выше рынка')
      above.unmount()
      const below = mountBar({ ...BAND, avg: 180000 }, MARKET, 'below')
      expect(below.find('[data-testid="band-vs-market"]').text()).toBe('Мы ниже рынка')
      below.unmount()
      // клиент правило не пересчитывает: рынка нет — вердикта нет (равенство средних — не повод)
      const silent = mountBar({ ...BAND, avg: 200000 }, MARKET, null)
      expect(silent.find('[data-testid="band-vs-market"]').text()).toBe('')
    })

  it('без маппинга рынок не показывается и не подставляется: пометка «Маппинга на АМТ нет»',
    async () => {
      const w = mountBar(BAND, null)
      expect(w.find('[data-testid="band-market-none"]').text())
        .toContain('Маппинга на АМТ нет — рынок не показываем')
      expect(w.find('[data-testid="band-market"]').exists()).toBe(false)
      // наша вилка и точка сотрудника на месте
      expect(w.findAll('.track .zone').length).toBeGreaterThan(0)
      expect(w.find('.pin').exists()).toBe(true)
    })

  it('вилки нет — понятное состояние, шкалы нет', async () => {
    const w = mountBar(null, null)
    expect(w.text()).toContain('Вилка для должности/грейда не найдена')
    expect(w.find('.track').exists()).toBe(false)
  })

  it('одна шкала: рыночная полка и наша вилка считаются от одного диапазона', async () => {
    // рыночная вилка далеко правее нашей — обе видны на общей оси (ни одна не «уехала»)
    const farMarket = { ...MARKET, min: 400000, avg: 450000, max: 500000 }
    const w = mountBar(BAND, farMarket, 'below')
    expect(w.find('[data-testid="band-vs-market"]').text()).toBe('Мы ниже рынка')
    // обе шкалы отрисованы
    expect(w.find('[data-testid="band-market"]').exists()).toBe(true)
    expect(w.findAll('.track .zone').length).toBeGreaterThan(0)
  })
})

describe('PayTab — проводка нашей и рыночной вилок в шкалу', () => {
  it('BandBar получает band и market из card.sensitive; история — отдельной таблицей', async () => {
    const w = mount(PayTab, {
      props: {
        card: {
          id: 7, quarterly_bonus: 0,
          sensitive: {
            salary: 180000, premium_pct: 0.2, salary_total: 231000, quarterly_bonus: 15000,
            band: BAND, market: MARKET, vs_market: 'equal',
            band_position: 0.6, band_position_label: 'в вилке, 60%',
            band_advice: ADVICE,
          },
        },
      },
    })
    await flushPromises()
    const bar = w.findComponent({ name: 'BandBar' })
    expect(bar.exists()).toBe(true)
    expect(bar.props('band')).toEqual(BAND)
    expect(bar.props('market')).toEqual(MARKET)
    expect(bar.props('vsMarket')).toBe('equal')
    expect(api.salaryHistory).toHaveBeenCalledWith('7')
  })

  it('рынка у сотрудника нет — в шкалу уходит null, никакого подставленного рынка', async () => {
    const w = mount(PayTab, {
      props: {
        card: {
          id: 8, quarterly_bonus: 0,
          sensitive: {
            salary: 180000, premium_pct: 0.2, salary_total: 231000, quarterly_bonus: 0,
            band: BAND, market: null, band_position: 0.6, band_position_label: 'в вилке, 60%',
            band_advice: ADVICE,
          },
        },
      },
    })
    await flushPromises()
    const bar = w.findComponent({ name: 'BandBar' })
    expect(bar.props('market')).toBeNull()
  })
})

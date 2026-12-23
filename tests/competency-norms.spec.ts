import { SESSION_GOALS } from './goals'
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import ToastService from 'primevue/toastservice'
import ConfirmationService from 'primevue/confirmationservice'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { nextTick } from 'vue'

// Радар компетенций по категориям (change competency-grade-norms, задачи 4.1–4.3):
// полигон нормы в RadarChart, чипы категорий с детализацией, переключатель norm_grade.
// размонтировать после каждого теста: слушатели документа радара не должны течь в следующие тесты
enableAutoUnmount(afterEach)

const radarMock = vi.fn()
const setOptionMock = vi.fn()
const zrOnMock = vi.fn()
const dispatchActionMock = vi.fn()

vi.mock('echarts', () => ({
  init: vi.fn(() => ({
    setOption: setOptionMock,
    dispatchAction: dispatchActionMock,
    resize: vi.fn(),
    dispose: vi.fn(),
    getZr: () => ({ on: zrOnMock }),
  })),
}))

vi.mock('../src/api/endpoints', () => ({
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []),
    types: vi.fn(async () => [
      { code: 'hard', title: 'Харды', order_no: 1 },
      { code: 'soft', title: 'Софты', order_no: 2 },
    ]),
    radar: (...args: unknown[]) => radarMock(...args),
    matrix: vi.fn(async () => []),
    sessions: vi.fn(async () => []),
    sessionDetail: vi.fn(async () => ({ rows: [], categories: { self: [], manager: [] } })),
    matrixItems: vi.fn(async () => []),
  },
  assignmentsApi: { mine: vi.fn(async () => []) },
  staffApi: { card: vi.fn(async () => ({ full_name: 'Тест', grade: 'Основной 1' })) },
  reviewsApi: { publicSettings: vi.fn(async () => ({ grades: [] })) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0 })) },
}))
vi.mock('../src/api/errors', () => ({
  errMsg: (e: unknown) => String(e),
  ApiError: class extends Error {},
  notifyApiError: () => undefined,
}))
// CompetenciesTab читает query диплинка (?type=&edit=1) — мок роутера обязателен;
// useRouter зовёт модалка аннулирования внутри вкладки (адрес списка сотрудников)
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/staff/5/comp', query: {} }),
  useRouter: () => ({ push: vi.fn(), resolve: (to: any) => ({ href: to.path }) }),
}))

import RadarChart from '../src/components/RadarChart.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import { competenciesApi } from '../src/api/endpoints'

const RADAR = {
  axis: ['Языки', 'Инструменты', 'Одинокий пункт'],
  self: [3.5, null, 2],
  manager: [4, 3, null],
  norm: [3.5, 4, 3],
  norm_grade: 'Основной 1',
  categories: [
    { name: 'Языки', items: [
      { item_id: 1, name: 'Python', self: 4, manager: 5, norm: 3 },
      { item_id: 2, name: 'Go', self: 3, manager: 3, norm: 4 },
    ] },
    { name: 'Инструменты', items: [
      { item_id: 3, name: 'Docker', self: null, manager: 3, norm: 4 },
      { item_id: 4, name: 'Kubernetes', self: null, manager: null, norm: 4 },
    ] },
    { name: 'Одинокий пункт', items: [
      { item_id: 5, name: 'Читаемость кода', self: 2, manager: null, norm: 3 },
    ] },
  ],
  gaps: [],
  matrices: [{ id: 12, type_code: 'hard', specialty: 'backend', version: 2 }],
  versions: [{ matrix_id: 12, version: 2, status: 'active', specialty: 'backend', latest_mark_date: null }],
  summary: { overestimated: [], growth_zones: [], avg_self: 3, avg_manager: 4 },
}

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  config.global.config.warnHandler = () => undefined
  config.global.plugins = [
    [PrimeVue, { theme: { preset: Aura } }],
    ToastService,
    ConfirmationService,
  ]
  radarMock.mockResolvedValue(structuredClone(RADAR))
})

// --- 4.1 RadarChart: оси-категории и полигон нормы ---

describe('RadarChart: категорийные оси и полигон нормы', () => {
  it('ось = категория; норма рисуется полигоном по осям, а не окружностью', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 400 })
    mount(RadarChart, {
      props: { axis: RADAR.axis, self: RADAR.self, manager: RADAR.manager, norm: RADAR.norm },
    })
    await nextTick()
    expect(setOptionMock).toHaveBeenCalled()
    const option = setOptionMock.mock.calls[0][0]
    expect(option.radar.indicator.map((i: { name: string }) => i.name)).toEqual(RADAR.axis)
    const series = option.series as { name: string; data: { value: number[] }[] }[]
    const norm = series.find((s) => s.name === 'Норма грейда')
    // полигон, а не плоская окружность: значения нормы различаются по осям
    expect(norm!.data[0].value).toEqual(RADAR.norm)
  })

  it('скалярная норма разворачивается в окружность (все оси одним значением)', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 400 })
    mount(RadarChart, { props: { axis: ['A', 'B'], norm: 5 } })
    await nextTick()
    const option = setOptionMock.mock.calls[0][0]
    const norm = (option.series as { name: string; data: { value: number[] }[] }[])
      .find((s) => s.name === 'Норма грейда')
    expect(norm!.data[0].value).toEqual([5, 5])
  })

  it('длинные подписи осей переносятся по словам ≤15 симв, ≤3 строки, хвост «…»', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 400 })
    mount(RadarChart, {
      props: {
        axis: [
          'Короткая',
          'Многопоточность / асинхронность / etc',
          'Очень очень очень длинная категория с большим количеством слов прямо много слов',
        ],
        norm: 1,
      },
    })
    await nextTick()
    const indicator = setOptionMock.mock.calls[0][0].radar.indicator
      .map((i: { name: string }) => i.name)
    expect(indicator[0]).toBe('Короткая')  // короткая — одной строкой
    expect(indicator[1]).toBe('Многопоточность\n/ асинхронность\n/ etc')
    // всё, что не влезло в 3 строки, обрезается с «…»
    expect(indicator[2]).toBe('Очень очень\nочень длинная\nкатегория с бо…')
    for (const name of indicator.slice(1)) {
      for (const line of name.split('\n')) expect(line.length).toBeLessThanOrEqual(15)
    }
  })

  it('клик по зоне подписи оси (zrender) эмитит axis-click ближайшей оси', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 400 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight',
      { configurable: true, get: () => 340 })
    zrOnMock.mockClear()
    const w = mount(RadarChart, { props: { axis: ['A', 'B', 'C', 'D'], norm: [1, 2, 3, 4] } })
    await nextTick()
    const handler = zrOnMock.mock.calls.find(([ev]: unknown[]) => ev === 'click')![1]
    // раскладка осей как в echarts: 0-я сверху, далее ПРОТИВ часовой (clockwise:false)
    handler({ offsetX: 200, offsetY: 8 })    // верх — ось A
    handler({ offsetX: 8, offsetY: 170 })    // левый край — ось B (не D!)
    handler({ offsetX: 392, offsetY: 170 })  // правый край — ось D (не B!)
    expect(w.emitted('axis-click')!.map((a: unknown[]) => a[0])).toEqual(['A', 'B', 'D'])
    handler({ offsetX: 200, offsetY: 170 })  // центр — клик по данным, не выбор категории
    handler({ target: {} })                   // клик по интерактивному элементу (легенда/точка)
    expect(w.emitted('axis-click')).toHaveLength(3)
  })

  it('подсказка (К19): узкий экран — в границах холста, длинная строка переносится; широкий — как прежде; касание гасит', async () => {
    const realMatchMedia = window.matchMedia
    const RealResizeObserver = globalThis.ResizeObserver
    // стаб из tests/setup.ts всегда «широкий» (matches: false) — подменяем на время теста; наблюдатель
    // холста — держит колбэк, чтобы рукой сымитировать пересечение порога каркаса
    const stubMatchMedia = (matches: boolean) => {
      window.matchMedia = ((query: string) => ({ matches, media: query })) as unknown as typeof window.matchMedia
    }
    let onResize: (() => void) | undefined
    // eslint-disable-next-line @typescript-eslint/no-extraneous-class
    globalThis.ResizeObserver = class {
      constructor(cb: () => void) { onResize = cb }
      observe() { /* noop */ }
      unobserve() { /* noop */ }
      disconnect() { /* noop */ }
    } as unknown as typeof ResizeObserver
    const fire = (pointerType: string) => {
      const event = new Event('pointerdown', { bubbles: true })
      Object.defineProperty(event, 'pointerType', { value: pointerType })
      document.body.dispatchEvent(event)
    }
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 400 })
    const w = mount(RadarChart, { props: { axis: ['A', 'B'], norm: 5 }, attachTo: document.body })
    try {
      await nextTick()
      const tooltipOf = () => setOptionMock.mock.calls.at(-1)![0].tooltip
      expect(tooltipOf().confine).toBe(false)  // широкий экран — как прежде
      expect(tooltipOf().extraCssText).toBeUndefined()

      stubMatchMedia(true)
      onResize!()  // пересекли порог каркаса — подсказка меняет режим
      expect(tooltipOf().confine).toBe(true)
      expect(tooltipOf().extraCssText).toContain('white-space:normal')

      dispatchActionMock.mockClear()
      fire('mouse')
      expect(dispatchActionMock).not.toHaveBeenCalled()  // мышь: ECharts гасит сам
      fire('touch')
      expect(dispatchActionMock).toHaveBeenCalledTimes(1)
      expect(dispatchActionMock).toHaveBeenCalledWith({ type: 'hideTip' })
    } finally {
      w.unmount()
      window.matchMedia = realMatchMedia
      globalThis.ResizeObserver = RealResizeObserver
    }
    dispatchActionMock.mockClear()
    fire('touch')
    expect(dispatchActionMock).not.toHaveBeenCalled()  // слушатель снят вместе с компонентом
  })
})

// --- 4.2/4.3 CompetenciesTab: чипы, детализация, следующая степень ---

const RadarStub = defineComponent({
  name: 'RadarChart',
  props: ['axis', 'self', 'manager', 'norm', 'session1', 'session2',
    'session1Default', 'session2Default', 'height', 'width'],
  template: '<div class="radar-stub" :data-axis="JSON.stringify(axis)" :data-norm="JSON.stringify(norm)" />',
})

function mountTab() {
  return mount(CompetenciesTab, {
    props: {
      employeeId: 5,
      perms: { edit_marks: true, is_self: false },
      grade: 'Основной 1',
      gradeOptions: [
        { label: 'Основной 1', value: 'Основной 1' },
        { label: 'Старший 1', value: 'Старший 1' },
      ],
    },
    global: { stubs: { teleport: true, RadarChart: RadarStub } },
  })
}

async function settle() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('CompetenciesTab: категории и следующая степень', () => {
  it('чипы только у категорий из >1 пункта; клик открывает детализацию с теми же сериями',
    async () => {
      const w = mountTab()
      await settle()
      const chips = w.findAll('.cat-chip')
      // «Одинокий пункт» из одного пункта — детализация не предлагается
      expect(chips.map((c) => c.text())).toEqual(['Языки2', 'Инструменты2'])
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(false)
      await chips[0].trigger('click')
      const detail = w.find('[data-testid="cat-detail"]')
      expect(detail.exists()).toBe(true)
      const detailChart = detail.findComponent(RadarStub)
      expect(JSON.parse(detailChart.attributes('data-axis')!)).toEqual(['Python', 'Go'])
      expect(JSON.parse(detailChart.attributes('data-norm')!)).toEqual([3, 4])
      // повторный клик закрывает
      await w.find('.cat-chip.active').trigger('click')
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(false)
    })

  it('клик по подписи оси на радаре открывает детализацию (повторный — закрывает)',
    async () => {
      const w = mountTab()
      await settle()
      const mainChart = w.find('.comp-radar').findComponent(RadarStub)
      await mainChart.vm.$emit('axis-click', 'Языки')
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(true)
      await mainChart.vm.$emit('axis-click', 'Языки')  // повторный — закрывает
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(false)
      await mainChart.vm.$emit('axis-click', 'Одинокий пункт')  // 1 пункт — не открывается
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(false)
      await mainChart.vm.$emit('axis-click', 'Самооценка')  // не категория — игнор
      expect(w.find('[data-testid="cat-detail"]').exists()).toBe(false)
    })

  it('переключатель «следующая степень» шлёт norm_grade грейда N+1', async () => {
    const w = mountTab()
    await settle()
    expect(radarMock).toHaveBeenCalledWith(5, 'hard', undefined, undefined, undefined)
    const toggle = w.find('[data-testid="norm-grade-toggle"]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.text()).toContain('Старший 1')
    await toggle.findAll('button')[1].trigger('click')
    await settle()
    expect(radarMock).toHaveBeenLastCalledWith(5, 'hard', undefined, 'Старший 1', undefined)
  })

  it('без следующего грейда (Ключевой 2) переключателя нет', async () => {
    const w = mount(CompetenciesTab, {
      props: {
        employeeId: 5,
        perms: {},
        grade: 'Ключевой 2',
        gradeOptions: [{ label: 'Ключевой 2', value: 'Ключевой 2' }],
      },
      global: { stubs: { teleport: true, RadarChart: RadarStub } },
    })
    await settle()
    expect(w.find('[data-testid="norm-grade-toggle"]').exists()).toBe(false)
  })
})

describe('CompetenciesTab: пустое состояние сессии — после чтения, не до', () => {
  it('пока сессии грузятся, «Сессии ассесмента нет» не рисуется; после чтения — рисуется', async () => {
    // вкладка перечитывает сессии при монтировании — держим все вызовы незавершёнными
    const sessions = competenciesApi.sessions as ReturnType<typeof vi.fn>
    sessions.mockImplementation(() => new Promise(() => {}))
    const w = mountTab()
    await flushPromises()
    expect(w.text()).not.toContain('Сессии ассесмента нет')
    w.unmount()
    sessions.mockImplementation(async () => [])
    const done = mountTab()
    await flushPromises()
    expect(done.text()).toContain('Сессии ассесмента нет')
  })
})

// --- обе стороны сравниваемых сессий (change competency-wave-followups, 4.6) ---

describe('RadarChart: обе стороны пары на радаре сравнения', () => {
  it('две сессии × две стороны — четыре контура; легенда называет сессию (цель, срок) и сторону', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 800 })
    setOptionMock.mockClear()
    const first = 'задать базу · до 2026-10-15'
    const second = 'плановый · до 2026-11-15'
    mount(RadarChart, { props: {
      axis: ['A', 'B'], norm: 5,
      session1: [4, 6], session1Label: first, session1Self: [3, 5],
      session2: [2, 4], session2Label: second, session2Self: [1, 3],
    } })
    await nextTick()
    const option = setOptionMock.mock.calls.at(-1)![0]
    const series = option.series as { name: string
      lineStyle: { type?: string; color: string } }[]
    expect(series.map((x) => x.name)).toEqual([
      `${first} · руководитель`, `${first} · самооценка`,
      `${second} · руководитель`, `${second} · самооценка`, 'Норма грейда'])
    // стороны различимы: оценка руководителя — пунктир, самооценка — сплошная;
    // цвет — цвет сессии (первая — фиолетовый, вторая — бирюзовый)
    const byName = Object.fromEntries(series.map((x) => [x.name, x]))
    expect(byName[`${first} · руководитель`].lineStyle).toEqual({ type: 'dashed', color: '#9333ea' })
    expect(byName[`${first} · самооценка`].lineStyle).toEqual({ color: '#9333ea' })
    expect(byName[`${second} · руководитель`].lineStyle).toEqual({ type: 'dashed', color: '#0d9488' })
    expect(byName[`${second} · самооценка`].lineStyle).toEqual({ color: '#0d9488' })
    // легенда echarts — включатель контуров: клик по подписи стороны скрывает её
    // до обратного клика (selectedMode по умолчанию); подписи — внизу, в одну строку,
    // цвет подписей — по действующей теме (в тестах — светлой)
    expect(option.legend).toEqual({ bottom: 0, textStyle: { color: '#475569' } })
  })

  it('системные пункты самооценки — отдельная полая линия «по норме грейда»', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth',
      { configurable: true, get: () => 800 })
    setOptionMock.mockClear()
    mount(RadarChart, { props: {
      axis: ['A', 'B'], norm: 5, session1Label: 'плановый · до 2026-11-15',
      session1Self: [3, 5], session1SelfDefault: [true, false],
    } })
    await nextTick()
    const names = (setOptionMock.mock.calls.at(-1)![0].series as { name: string }[]).map((x) => x.name)
    expect(names).toEqual(['плановый · до 2026-11-15 · самооценка',
      'плановый · до 2026-11-15 · самооценка (по норме грейда)', 'Норма грейда'])
  })
})

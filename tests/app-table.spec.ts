import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { defineComponent, h, ref } from 'vue'
import Column from 'primevue/column'
import AppTable from '../src/components/AppTable.vue'

function rows(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Строка ${i + 1}` }))
}

describe('AppTable: системный компонент таблиц', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('≤20 строк — пагинатор скрыт; >20 — показан (авто-правило)', async () => {
    const small = mount(AppTable, { props: { value: rows(5), tableTestid: 't1' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(small.find('.p-paginator').exists()).toBe(false)
    expect(small.find('[data-testid="t1-empty"]').exists()).toBe(false)

    const big = mount(AppTable, { props: { value: rows(21), tableTestid: 't2' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(big.find('.p-paginator').exists()).toBe(true)
    expect(big.text()).toContain('1–20 из 21')
  })

  it('пустое значение — заглушка «Нет данных» (пагинатора нет)', () => {
    const w = mount(AppTable, { props: { value: [], tableTestid: 't3' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(w.find('[data-testid="t3-empty"]').text()).toBe('Нет данных')
    expect(w.find('.p-paginator').exists()).toBe(false)
  })

  // lazy-таблицы (реестр заданий, сессий, журналы): страницы грузит сервер, total знает
  // он — явный paginator побеждает авто-правило «строк больше rows», иначе полная
  // страница (50 из 120) оставалась без пагинатора
  it('lazy-таблица: явный paginator побеждает авто-правило — полная страница не теряет пагинатор', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const full = mount(AppTable, {
      attrs: { lazy: true, rows: 50, paginator: true, totalRecords: 120, first: 0 },
      props: { value: rows(50), tableTestid: 't-lazy' }, slots: { default: col },
    })
    expect(full.find('.p-paginator').exists()).toBe(true)
    // явный false — тоже побеждает (авто-правило на 21 строке включило бы пагинатор)
    const off = mount(AppTable, {
      attrs: { paginator: false }, props: { value: rows(21), tableTestid: 't-lazy-off' },
      slots: { default: col },
    })
    expect(off.find('.p-paginator').exists()).toBe(false)
  })

  it('строка фильтров — слот + счётчик строк', () => {
    const w = mount(AppTable, {
      props: { value: rows(7), tableTestid: 't4' },
      slots: {
        default: () => h(Column, { field: 'name', header: 'N' }),
        filters: () => h('input', { placeholder: 'поиск' }),
      },
    })
    expect(w.find('.app-table-filters input').exists()).toBe(true)
    expect(w.find('.app-table-count').text()).toBe('строк: 7')
  })

  // единый формат таблиц: фильтры — одним блоком над таблицей; быстрые фильтры
  // (плашки с числом) — вторым рядом того же блока
  it('фильтры — одним блоком: поля первым рядом, слот #quick — вторым; счётчик всегда, у lazy-таблицы — total', () => {
    const both = mount(AppTable, {
      props: { value: rows(2), total: 37, tableTestid: 't4b' },
      slots: {
        default: () => h(Column, { field: 'name', header: 'N' }),
        filters: () => h('input', { placeholder: 'поиск' }),
        quick: () => h('button', { class: 'fchip' }, 'Просрочено · 3'),
      },
    })
    const block = both.find('.app-table-filters')
    const lines = block.findAll('.app-table-row')
    expect(lines).toHaveLength(2)
    expect(lines[0]!.find('input').exists()).toBe(true)
    expect(lines[1]!.find('.fchip').text()).toBe('Просрочено · 3')
    // счётчик — один, в последнем ряду: для lazy-таблицы это total, а не размер страницы
    expect(block.findAll('.app-table-count')).toHaveLength(1)
    expect(lines[1]!.find('.app-table-count').text()).toBe('строк: 37')
    expect(lines[0]!.find('.app-table-count').exists()).toBe(false)

    // только быстрые фильтры — блок есть, счётчик в их ряду
    const quickOnly = mount(AppTable, {
      props: { value: rows(3), tableTestid: 't4c' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }),
               quick: () => h('button', { class: 'fchip' }, 'Все · 3') },
    })
    expect(quickOnly.findAll('.app-table-row')).toHaveLength(1)
    expect(quickOnly.find('.app-table-count').text()).toBe('строк: 3')
    // без фильтров блока нет
    const bare = mount(AppTable, { props: { value: rows(1), tableTestid: 't4d' },
                                  slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(bare.find('.app-table-filters').exists()).toBe(false)
  })

  // плавающая шапка (ui-design-system «Шапка таблицы — плавающая»): «текущая» таблица
  // (app-table-flow) держит фильтры и заголовки прибитыми к странице; со scroll-height
  // не течёт — своя прокрутка, шапку прибивает PrimeVue; объявленная scrollable течёт,
  // пока вписывается в панель (в jsdom ширины нет — вписывается; замер ширины — e2e)
  it('плавающая шапка: flow у таблицы со страницей; без flow — только при своей прокрутке по высоте', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const table = (attrs: Record<string, unknown>, testid: string) =>
      mount(AppTable, { attrs, props: { value: rows(2), tableTestid: testid }, slots: { default: col } })
    expect(table({}, 'f1').classes()).toContain('app-table-flow')
    expect(table({ scrollable: true }, 'f2').classes()).toContain('app-table-flow')
    expect(table({ scrollable: true, 'scroll-height': '560px' }, 'f3').classes())
      .not.toContain('app-table-flow')
    // высота блока фильтров — переменной корня (под неё прибиваются заголовки)
    const withFilters = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'f4' },
      slots: { default: col, filters: () => h('input') },
    })
    expect(withFilters.attributes('style')).toContain('--filters-h')
  })

  // слот #actions (ui-design-system «Обновление таблицы — в прибитом блоке»): кнопка
  // перечитывания живёт в блоке фильтров — в последнем его ряду, рядом со счётчиком
  it('слот #actions — в последнем ряду блока фильтров, рядом со счётчиком строк', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const act = () => h('button', { 'aria-label': 'Обновить' }, 'r')
    const withQuick = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a1' },
      slots: { default: col, filters: () => h('input'), quick: () => h('span', { class: 'chip' }, 'q'),
               actions: act },
    })
    const rowsQ = withQuick.findAll('.app-table-row')
    expect(rowsQ).toHaveLength(2)
    expect(rowsQ[0]!.find('button').exists()).toBe(false)
    expect(rowsQ[1]!.find('button[aria-label="Обновить"]').exists()).toBe(true)
    expect(rowsQ[1]!.find('.app-table-count').text()).toBe('строк: 2')
    // без быстрых фильтров последний ряд — ряд полей
    const noQuick = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a2' },
      slots: { default: col, filters: () => h('input'), actions: act },
    })
    expect(noQuick.findAll('.app-table-row')).toHaveLength(1)
    expect(noQuick.find('.app-table-row button[aria-label="Обновить"]').exists()).toBe(true)
    // без слота кнопки нет
    const bare = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a3' },
      slots: { default: col, filters: () => h('input') },
    })
    expect(bare.find('.app-table-filters button').exists()).toBe(false)
  })

  it('выбор по ключам: чекбокс строки кликом, select-all с indeterminate', async () => {
    const selected = ref(new Set<string>(['2']))
    const toggle = (k: string) => {
      const n = new Set(selected.value)
      n.has(k) ? n.delete(k) : n.add(k)
      selected.value = n
    }
    const host = defineComponent({
      setup: () => () => h(AppTable, {
        value: rows(3), rowKey: 'id', tableTestid: 't5',
        selectedKeys: selected.value, onToggleKey: toggle,
      }, () => [h(Column, { field: 'name', header: 'N' })]),
    })
    const w = mount(host)
    // клик по чекбоксу строки 1 → emit toggle-key
    await w.find('[data-testid="t5-check-1"]').find('input').trigger('change')
    expect(selected.value.has('1')).toBe(true)
    expect(selected.value.has('2')).toBe(true)   // прежний выбор живёт
    // indeterminate на select-all (выбраны не все)
    expect(w.find('[data-testid="t5-check-all"]').attributes('data-p-indeterminate')).toBeDefined()
  })

  it('без selectedKeys колонки выбора нет', () => {
    const w = mount(AppTable, { props: { value: rows(2), tableTestid: 't6' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(w.find('[data-testid="t6-check-1"]').exists()).toBe(false)
  })
})

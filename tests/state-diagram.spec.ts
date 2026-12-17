import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// График стейт-машины из каталога (entity-state-transitions-journal, D21): раскладка —
// чистый модуль domain/stateDiagram, здесь — её инварианты; компонент — попапы.
import StateMachineDiagram from '../src/components/StateMachineDiagram.vue'
import { DIAGRAM, layoutMachine, outgoing, whereText } from '../src/domain/stateDiagram'
import type { StateMachine } from '../src/api/endpoints'

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

const place = (name: string, label: string, description = `что происходит: ${label}`) =>
  ({ name, label, description })
const tr = (name: string, label: string, from: string[], to: string | null) =>
  ({ name, label, from, to, actors: 'администратор', preconditions: ['нет открытой сессии'],
     effects: ['стороны созданы'], ui: 'карточка сотрудника', birth_places: [] })

const SESSION: StateMachine = {
  type: 'assessment_session', title: 'Ассесмент-сессия', description: 'жизненный цикл сессии',
  places: [place('open', 'в работе'), place('pending_approval', 'на утверждении'),
           place('approved', 'утверждена'), place('completed', 'завершена'),
           place('annulled', 'аннулирована')],
  transitions: [
    tr('launch', 'Запустить сессию', [], 'open'),
    tr('confirm_side', 'Завершить сторону', ['open'], 'pending_approval'),
    // параллельный переход: те же источники и цель — одна линия
    tr('force_close_side', 'Принудительное закрытие стороны', ['open'], 'pending_approval'),
    tr('return_side', 'Вернуть сторону на доработку', ['pending_approval', 'approved'], 'open'),
    tr('approve', 'Утвердить', ['pending_approval'], 'approved'),
    tr('close_session', 'Закрыть сессию', ['open', 'pending_approval'], 'completed'),
    tr('annul', 'Аннулировать сессию', ['open', 'pending_approval', 'approved'], 'annulled'),
    tr('extend_deadline', 'Продлить дедлайн', ['open', 'pending_approval'], null),
    // «сам в себя» из «в работе» — без смены; из «на утверждении» — возврат
    tr('force_close_and_relaunch', 'Завершить прежнюю и запустить', ['open', 'pending_approval'], 'open'),
    tr('hide', 'Скрыть или удалить', ['open', 'pending_approval', 'approved', 'completed', 'annulled'], null),
  ],
}

/** все числа «V y» пути линии — вертикальные координаты линии */
const vYs = (d: string): number[] => d.split(' ').filter((_, i, all) => all[i - 1] === 'V').map(Number)

describe('раскладка графика: линии и состояния', () => {
  const layout = layoutMachine(SESSION)

  it('каждый переход — ровно на одной линии или в списке «без смены состояния»', () => {
    const onEdges = layout.edges.flatMap((e) => e.items.map((t) => t.name))
    const listed = layout.noChange.map((t) => t.name)
    expect(new Set([...onEdges, ...listed])).toEqual(new Set(SESSION.transitions.map((t) => t.name)))
    expect(onEdges).toHaveLength(new Set(onEdges).size)
    // без смены: to пуст; «сам в себя» без других источников — сюда же
    expect(listed.sort()).toEqual(['extend_deadline', 'hide'])
  })

  it('параллельные переходы (те же источники и цель) — одна линия с обеими подписями', () => {
    const merged = layout.edges.find((e) => e.items.length === 2)!
    expect(merged.items.map((t) => t.name)).toEqual(['confirm_side', 'force_close_side'])
    expect(merged.lines).toContain('Завершить сторону')
    expect(merged.lines.join(' ')).toContain('Принудительное закрытие стороны')
    expect(layout.edges).toHaveLength(7)
  })

  it('создание — линия из начальной точки в первое состояние', () => {
    const launch = layout.edges.find((e) => e.items[0]!.name === 'launch')!
    expect(launch.srcXs).toEqual([layout.startX])
    expect(launch.toX).toBe(layout.nodes[0]!.x - DIAGRAM.dstDx)
    expect(launch.back).toBe(false)
  })

  it('возвраты — под рядом состояний, переходы вперёд — над ним', () => {
    const nodeTop = layout.rowY - DIAGRAM.nodeH / 2
    const nodeBot = layout.rowY + DIAGRAM.nodeH / 2
    const byName = (name: string) => layout.edges.find((e) => e.items.some((t) => t.name === name))!
    for (const name of ['return_side', 'force_close_and_relaunch']) {
      expect(byName(name).back).toBe(true)
      for (const y of vYs(byName(name).d)) expect(y).toBeGreaterThanOrEqual(nodeBot)
    }
    for (const name of ['launch', 'confirm_side', 'approve', 'close_session', 'annul']) {
      expect(byName(name).back).toBe(false)
      for (const y of vYs(byName(name).d)) expect(y).toBeLessThanOrEqual(nodeTop)
    }
  })

  it('«сам в себя» убирается из источников: линия только из остальных состояний', () => {
    const relaunch = layout.edges.find((e) => e.items[0]!.name === 'force_close_and_relaunch')!
    expect(relaunch.srcIdx).toEqual([1])  // только «на утверждении»
  })

  it('у каждой линии свой ярус (не сливаются), короче — ниже; в одно состояние — разные входы', () => {
    const span = (e: { max: number; min: number }) => e.max - e.min
    for (const back of [false, true]) {
      const edges = layout.edges.filter((e) => e.back === back)
      // ярусы с нуля без пропусков, по одной линии на ярус
      expect(edges.map((e) => e.level).sort((a, b) => a - b)).toEqual(edges.map((_, i) => i))
      for (const e of edges) for (const o of edges.filter((x) => x.level < e.level)) {
        // допуск — шаг входа: линия, входящая в занятую точку, отступает левее
        expect(span(e)).toBeGreaterThanOrEqual(span(o) - DIAGRAM.dstStep)
      }
    }
    // два возврата в «в работе» — две точки входа, а не одна стрелка на оба перехода
    const toOpen = layout.edges.filter((e) => e.back && e.toIdx === 0)
    expect(toOpen).toHaveLength(2)
    expect(new Set(toOpen.map((e) => e.toX)).size).toBe(2)
    for (const e of toOpen) {
      expect((layout.nodes[0]!.x - DIAGRAM.dstDx - e.toX) % DIAGRAM.dstStep).toBe(0)
    }
  })

  it('подпись не пересекается вертикалями соседних линий, когда есть свободный промежуток', () => {
    for (const e of layout.edges) {
      const points = [...e.srcXs, e.toX].sort((a, b) => a - b)
      const roomy = points.some((p, i) => i < points.length - 1 && points[i + 1] - p >= e.labelW + 24)
      if (!roomy) continue
      const half = e.labelW / 2
      for (const p of points) {
        expect(p > e.midX - half && p < e.midX + half).toBe(false)
      }
    }
  })

  it('высота схемы вмещает все линии; конечные состояния — без выходов со сменой', () => {
    for (const e of layout.edges) for (const y of vYs(e.d)) expect(y).toBeGreaterThan(0)
    const final = layout.nodes.filter((n) => n.final).map((n) => n.name).sort()
    expect(final).toEqual(['annulled', 'completed'])
    for (const e of layout.edges) for (const y of vYs(e.d)) expect(y).toBeLessThan(layout.h)
  })

  it('плотный ряд (7 состояний): узлы уже питча и не наезжают друг на друга, подпись — по ширине узла', () => {
    const dense = layoutMachine({
      ...SESSION,
      places: [...SESSION.places, place('draft', 'черновик'), place('fix', 'запрошена правка сторонами')],
    })
    // питч ряда 760/6 ≈ 127 — уже узла по умолчанию (132): узел сжимается, ряд — нет
    expect(dense.nodes[0]!.w).toBeLessThan(DIAGRAM.nodeW)
    expect(layout.nodes[0]!.w).toBe(DIAGRAM.nodeW)
    for (const l of [layout, dense]) {
      for (const [i, n] of l.nodes.entries()) {
        // сосед: левый край правее правого края предыдущего + зазор (координаты округлены — допуск 1)
        const next = l.nodes[i + 1]
        if (next) expect(next.x - next.w / 2).toBeGreaterThanOrEqual(n.x + n.w / 2 + DIAGRAM.nodeGap - 1)
        for (const line of n.lines) expect(line.length * DIAGRAM.nodeCharW).toBeLessThanOrEqual(n.w - DIAGRAM.nodePad)
      }
      const last = l.nodes.at(-1)!
      expect(last.x + last.w / 2).toBeLessThanOrEqual(DIAGRAM.w)
      expect(l.startX).toBeGreaterThan(0)
    }
    // «на утверждении» в сузившемся узле — одной строкой; длинная — переносится
    expect(dense.nodes[1]!.lines).toEqual(['на утверждении'])
    expect(dense.nodes.at(-1)!.lines.every((line) => line.length <= 14)).toBe(true)
  })

  it('подпись короткой линии переносится по ширине линии: целиком между стволом и стрелкой', () => {
    const dense = layoutMachine({
      ...SESSION,
      places: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => place(n, n)),
      transitions: [
        tr('create', 'Создать', [], 'a'),
        tr('short', 'Завершить сторону', ['a'], 'b'),
        // слово длиннее предела переноса — строкой целиком
        tr('long', 'Принудительное закрытие', ['b'], 'c'),
      ],
    })
    const byName = (name: string) => dense.edges.find((e) => e.items[0]!.name === name)!
    expect(byName('short').lines).toEqual(['Завершить', 'сторону'])
    expect(byName('long').lines).toEqual(['Принудительное', 'закрытие'])
    for (const name of ['create', 'short', 'long']) {
      const e = byName(name)
      expect(e.midX - e.labelW / 2).toBeGreaterThanOrEqual(Math.min(...e.srcXs))
      expect(e.midX + e.labelW / 2).toBeLessThanOrEqual(e.toX)
    }
  })
})

describe('попапы графика: значок у линии, у состояния, действие без смены', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  function mountDiagram() {
    return mount(StateMachineDiagram, {
      props: { machine: SESSION },
      attachTo: document.body,
    })
  }

  it('начало каждой линии — точка у источника; у конца — стрелка; создание выходит из начальной точки', () => {
    const w = mountDiagram()
    // источников, кроме создания: 1 + 2 + 1 + 2 + 3 + 1
    expect(w.findAll('.sm-dot')).toHaveLength(10)
    expect(w.findAll('[data-testid^="sm-edge-"] > path').every((p) => p.attributes('marker-end') === 'url(#sm-arrow)')).toBe(true)
    w.unmount()
  })

  it('значок линии с параллельными переходами: подробности каждого — кто, условия, последствия, где', async () => {
    const w = mountDiagram()
    await w.find('[data-testid="sm-info-confirm_side+force_close_side"]').trigger('click')
    expect(w.find('[data-testid="sm-pop-confirm_side"]').text()).toContain('Кто')
    for (const key of ['Условия', 'Что произойдёт', 'Где в интерфейсе']) {
      expect(w.find('[data-testid="sm-pop-force_close_side"]').text()).toContain(key)
    }
    expect(w.find('[data-testid="sm-pop-return_side"]').exists()).toBe(false)
    await w.find('.wf-pop-x').trigger('click')
    expect(w.find('[data-testid="sm-pop"]').exists()).toBe(false)
    w.unmount()
  })

  it('значок состояния: что на нём происходит и переходы из него', async () => {
    const w = mountDiagram()
    await w.find('[data-testid="sm-node-info-open"]').trigger('click')
    const pop = w.find('[data-testid="sm-pop"]').text()
    expect(pop).toContain('в работе')
    expect(pop).toContain('что происходит: в работе')
    expect(pop).toContain('Завершить сторону → на утверждении')
    expect(pop).toContain('Закрыть сессию → завершена')
    // создания и действий без смены в списке выходов нет
    expect(pop).not.toContain('Запустить сессию')
    expect(pop).not.toContain('Продлить дедлайн')
    w.unmount()
  })

  it('действие без смены состояния — списком под графиком; клик — подробности', async () => {
    const w = mountDiagram()
    const list = w.find('[data-testid="sm-nochange"]').text()
    // где применимо — рядом с действием (отбитое отступом: Vue выкидывает пробелы между элементами)
    expect(list).toContain('Продлить дедлайн')
    expect(list).toContain('(в работе, на утверждении)')
    expect(list).toContain('Скрыть или удалить')
    expect(list).toContain('(во всех состояниях)')
    await w.find('[data-testid="sm-nochange-extend_deadline"]').trigger('click')
    expect(w.find('[data-testid="sm-pop-extend_deadline"]').text()).toContain('без смены')
    w.unmount()
  })
})

describe('помощники попапа', () => {
  it('outgoing: переходы со сменой из состояния, кроме создания и действий без смены', () => {
    // force_close_and_relaunch доступен и из «в работе» (там смены нет, из «на утверждении» — возврат)
    expect(outgoing(SESSION, 'open').map((t) => t.name).sort())
      .toEqual(['annul', 'close_session', 'confirm_side', 'force_close_and_relaunch', 'force_close_side'])
  })

  it('whereText: все состояния — словами, иначе — подписи источников', () => {
    const labelOf = (name: string) => SESSION.places.find((p) => p.name === name)!.label
    expect(whereText(SESSION, SESSION.transitions[8]!, labelOf)).toBe('в работе, на утверждении')
    expect(whereText(SESSION, SESSION.transitions[9]!, labelOf)).toBe('во всех состояниях')
  })
})

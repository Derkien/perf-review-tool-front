import { describe, expect, it, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// График стейт-машины из каталога (entity-state-transitions-journal, D27): раскладка —
// чистый модуль domain/stateDiagram на библиотеке dagre, здесь — её инварианты
// («линии не сливаются, начало и конец читаются» — заказчик 18.12); компонент — попапы.
import StateMachineDiagram from '../src/components/StateMachineDiagram.vue'
import { DIAGRAM, layoutMachine, outgoing, whereText,
         type DiagramEdge, type DiagramLayout, type Pt } from '../src/domain/stateDiagram'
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
    // параллельный переход: тот же источник и цель — одна линия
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

type Box = { x: number; y: number; w: number; h: number }
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
/** коробка состояния */
const boxOf = (l: DiagramLayout, name: string | null): Box =>
  l.nodes.filter((n) => n.name === name).map((n) => ({ x: n.x, y: n.y, w: n.w, h: DIAGRAM.nodeH }))[0]!
const nodeBoxes = (l: DiagramLayout): Box[] => l.nodes.map((n) => boxOf(l, n.name))
const labelBox = (e: DiagramEdge): Box => ({ x: e.label.x, y: e.label.y, w: e.label.w, h: e.label.h })

/** точки линии с шагом 1/24 участка (путь M, L, C) */
function sample(d: string): Pt[] {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
  const out: Pt[] = [{ x: n[0]!, y: n[1]! }]
  let i = 2
  let from = out[0]!
  while (i < n.length) {
    const c1 = { x: n[i]!, y: n[i + 1]! }, c2 = { x: n[i + 2]!, y: n[i + 3]! }
    const end = { x: n[i + 4]!, y: n[i + 5]! }
    i += 6
    for (let k = 1; k <= 24; k++) {
      const t = k / 24, u = 1 - t
      out.push({
        x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
        y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
      })
    }
    from = end
  }
  return out
}
/** точка — на прямой части грани коробки (углы скруглены) */
const onBorder = (p: Pt, b: Box): boolean =>
  (Math.abs(Math.abs(p.x - b.x) - b.w / 2) < 0.6 && Math.abs(p.y - b.y) <= b.h / 2 - 14) ||
  (Math.abs(Math.abs(p.y - b.y) - b.h / 2) < 0.6 && Math.abs(p.x - b.x) <= b.w / 2 - 14)
const inside = (p: Pt, b: Box, tol = 0): boolean =>
  Math.abs(p.x - b.x) < b.w / 2 - tol && Math.abs(p.y - b.y) < b.h / 2 - tol
const overlap = (a: Box, b: Box, tol = 0): boolean =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 - tol && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - tol

describe('раскладка графика: линии и состояния', () => {
  const layout = layoutMachine(SESSION)
  const byName = (name: string): DiagramEdge =>
    layout.edges.find((e) => e.items.some((t) => t.name === name))!

  it('каждый переход — на одной линии из каждого своего источника либо в списке «без смены состояния»', () => {
    const onEdges = layout.edges.flatMap((e) => e.items.map((t) => `${t.name} из ${e.src}`))
    expect(new Set(onEdges).size).toBe(onEdges.length)
    expect(new Set([...onEdges.map((k) => k.split(' из ')[0]), ...layout.noChange.map((t) => t.name)]))
      .toEqual(new Set(SESSION.transitions.map((t) => t.name)))
    // без смены: to пуст; «сам в себя» без других источников — сюда же
    expect(layout.noChange.map((t) => t.name).sort()).toEqual(['extend_deadline', 'hide'])
    // переходы линии идут из её источника в её цель
    for (const e of layout.edges) {
      expect(e.key).toBe(`${e.src}>${e.dst}`)
      for (const t of e.items) {
        expect(t.to).toBe(e.dst)
        if (e.src === null) expect(t.from).toEqual([])
        else expect(t.from).toContain(e.src)
      }
    }
  })

  it('параллельные переходы (тот же источник и цель) — одна линия; подпись — первый переход и число остальных', () => {
    const merged = layout.edges.find((e) => e.items.length === 2)!
    expect(merged.items.map((t) => t.name)).toEqual(['confirm_side', 'force_close_side'])
    expect(merged.key).toBe('open>pending_approval')
    // плашка со всеми названиями была размером с узел; все названия — у значка и в таблице
    expect(merged.lines).toEqual(['Завершить', 'сторону +1'])
    expect(merged.title).toBe('Завершить сторону, Принудительное закрытие стороны')
    expect(layout.edges).toHaveLength(10)
  })

  it('переход из нескольких состояний — отдельная линия из каждого, со своей точкой старта и входа', () => {
    const annul = layout.edges.filter((e) => e.items[0]!.name === 'annul')
    expect(annul.map((e) => e.src)).toEqual(['open', 'pending_approval', 'approved'])
    const apart = (ps: Pt[]): void => {
      for (let i = 1; i < ps.length; i++) expect(dist(ps[i - 1]!, ps[i]!)).toBeGreaterThanOrEqual(DIAGRAM.portGap / 2)
    }
    apart(annul.map((e) => e.points[0]!))
    apart(annul.map((e) => e.points.at(-1)!))
  })

  it('создание — линия из начальной точки; слева направо: за начальной точкой — первое состояние', () => {
    const launch = byName('launch')
    expect(launch.src).toBeNull()
    expect(dist(launch.points[0]!, layout.start)).toBeLessThanOrEqual(DIAGRAM.start / 2 + 0.6)
    expect(launch.back).toBe(false)
    const open = layout.nodes[0]!
    expect(open.x).toBeGreaterThan(layout.start.x)
    expect(launch.points.at(-1)!.x).toBeCloseTo(open.x - open.w / 2, 0)
  })

  it('возврат — линия назад (пунктир): только те, чья цель левее источника', () => {
    const x = (name: string): number => layout.nodes.find((n) => n.name === name)!.x
    for (const e of layout.edges) expect(e.back).toBe(e.src !== null && x(e.src!) > x(e.dst))
    // «в работе» ← «на утверждении» и ← «утверждена» — возвраты; вперёд — нет
    expect(layout.edges.filter((e) => e.back).map((e) => e.key).sort())
      .toEqual(['approved>open', 'pending_approval>open'])
    expect(byName('approve').back).toBe(false)
    expect(byName('return_side').back).toBe(true)
  })

  it('«сам в себя» убирается из источников: линия только из остальных состояний', () => {
    expect(byName('force_close_and_relaunch').src).toBe('pending_approval')
  })

  it('линия начинается на границе источника и заканчивается на границе цели', () => {
    for (const e of layout.edges) {
      if (e.src !== null) expect(onBorder(e.points[0]!, boxOf(layout, e.src)), `${e.key}: начало`).toBe(true)
      expect(onBorder(e.points.at(-1)!, boxOf(layout, e.dst)), `${e.key}: конец`).toBe(true)
    }
  })

  it('концы линий на одной грани узла — вразрядку, а не одна точка на несколько стрелок', () => {
    const sides = new Map<string, Pt[]>()
    const add = (name: string, p: Pt): void => {
      const n = boxOf(layout, name)
      const side = Math.abs(p.x - n.x) / (n.w / 2) > Math.abs(p.y - n.y) / (n.h / 2)
        ? (p.x > n.x ? 'right' : 'left') : (p.y > n.y ? 'bottom' : 'top')
      const key = `${name}:${side}`
      sides.set(key, [...(sides.get(key) ?? []), p])
    }
    for (const e of layout.edges) {
      if (e.src !== null) add(e.src, e.points[0]!)
      add(e.dst, e.points.at(-1)!)
    }
    for (const [side, ps] of sides) {
      const sorted = [...ps].sort((a, b) => (a.x - b.x) || (a.y - b.y))
      for (let i = 1; i < sorted.length; i++) {
        expect(dist(sorted[i - 1]!, sorted[i]!), side).toBeGreaterThanOrEqual(4)
      }
    }
  })

  it('плашка подписи — на своей линии и не наезжает на узлы, чужие плашки и чужие линии', () => {
    const nodes = nodeBoxes(layout)
    const curves = new Map(layout.edges.map((e) => [e, sample(e.d)]))
    for (const e of layout.edges) {
      const box = labelBox(e)
      for (const n of nodes) expect(overlap(box, n, 1), `${e.key}: наезд на состояние`).toBe(false)
      for (const o of layout.edges) {
        if (o === e) continue
        expect(overlap(box, labelBox(o), 1), `${e.key}: наезд на плашку ${o.key}`).toBe(false)
        expect(curves.get(o)!.some((p) => inside(p, box, 1)), `${e.key}: линию ${o.key} закрывает`).toBe(false)
      }
      // своя линия проходит через плашку (плашка — на линии)…
      expect(curves.get(e)!.some((p) => inside(p, box)), e.key).toBe(true)
      // …и не накрыты ни точка старта, ни стрелка
      expect(dist(e.label, e.points[0]!)).toBeGreaterThan(e.label.w / 2)
      expect(dist(e.label, e.points.at(-1)!)).toBeGreaterThan(e.label.w / 2)
    }
  })

  it('линии не сливаются: нет общего участка; линия не проходит сквозь состояния', () => {
    const curves = new Map(layout.edges.map((e) => [e, sample(e.d)]))
    for (const a of layout.edges) {
      const pa = curves.get(a)!
      // чужие состояния — не пересекает; своё — покидает и не возвращается
      for (const n of layout.nodes) {
        if (n.name === a.src || n.name === a.dst) continue
        expect(pa.some((p) => inside(p, boxOf(layout, n.name), 1.5)), `${a.key}: сквозь ${n.name}`).toBe(false)
      }
      if (a.src !== null) {
        const own = boxOf(layout, a.src)
        expect(pa.some((p) => dist(p, pa[0]!) > 6 && inside(p, own, 1.5)), `${a.key}: возвращается в источник`).toBe(false)
      }
      const target = boxOf(layout, a.dst)
      expect(pa.some((p) => dist(p, pa.at(-1)!) > 8 && inside(p, target, 1.5)), `${a.key}: входит в цель сбоку`).toBe(false)
      // с другой линией — общего участка нет (у общего конца и общего старта линии сходятся — это не слияние)
      for (const b of layout.edges.filter((o) => o.key > a.key)) {
        const pb = curves.get(b)!
        let run = 0
        for (const p of pa) {
          const atEnds = [pa[0]!, pa.at(-1)!, pb[0]!, pb.at(-1)!].some((q) => dist(p, q) < 6)
          run = !atEnds && pb.some((q) => dist(p, q) < 1.2) ? run + 1 : 0
          expect(run, `${a.key} и ${b.key}: общий участок`).toBeLessThan(4)
        }
      }
    }
  })

  it('схема вмещает всё нарисованное: линии, плашки, состояния, начальную точку', () => {
    const all: Pt[] = [layout.start]
    for (const n of nodeBoxes(layout)) {
      all.push({ x: n.x - n.w / 2, y: n.y - n.h / 2 }, { x: n.x + n.w / 2, y: n.y + n.h / 2 })
    }
    for (const e of layout.edges) {
      const b = labelBox(e)
      all.push({ x: b.x - b.w / 2, y: b.y - b.h / 2 }, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, ...sample(e.d))
    }
    for (const p of all) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(layout.w)
      expect(p.y).toBeLessThanOrEqual(layout.h)
    }
  })

  it('конечные состояния — без выходов со сменой', () => {
    expect(layout.nodes.filter((n) => n.final).map((n) => n.name).sort())
      .toEqual(['annulled', 'completed'])
  })

  it('подпись переносится по словам; слово длиннее предела — строкой целиком', () => {
    const chain = layoutMachine({
      ...SESSION,
      places: [place('a', 'черновик'), place('b', 'на согласовании'), place('c', 'активна')],
      transitions: [
        tr('create', 'Создать', [], 'a'),
        tr('short', 'Завершить сторону', ['a'], 'b'),
        // слово длиннее предела переноса — строкой целиком
        tr('long', 'Принудительное закрытие', ['b'], 'c'),
      ],
    })
    const lines = (key: string): string[] => chain.edges.find((e) => e.key === key)!.lines
    expect(lines('a>b')).toEqual(['Завершить', 'сторону'])
    expect(lines('b>c')).toEqual(['Принудительное', 'закрытие'])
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
    // линий с источником: 1 + 1 + 1 + 1 + 2 + 3 (возвраты — отдельная линия из каждого состояния)
    expect(w.findAll('.sm-dot')).toHaveLength(9)
    expect(w.findAll('[data-testid^="sm-edge-"] > path').every((p) => p.attributes('marker-end') === 'url(#sm-arrow)')).toBe(true)
    // переход из трёх состояний — три линии, у каждой свой источник
    const annul = w.findAll('[data-testid="sm-edge-annul"]')
    expect(annul).toHaveLength(3)
    expect(annul.map((e) => e.attributes('data-from'))).toEqual(['open', 'pending_approval', 'approved'])
    w.unmount()
  })

  it('возврат — пунктирная линия (класс и направление), переход вперёд — сплошная', () => {
    const w = mountDiagram()
    const edge = (names: string) => w.find(`[data-testid="sm-edge-${names}"]`)
    expect(edge('return_side').attributes('data-dir')).toBe('back')
    expect(edge('return_side').classes()).toContain('back')
    expect(edge('approve').attributes('data-dir')).toBe('fwd')
    expect(edge('approve').classes()).not.toContain('back')
    // создание — вперёд, без точки старта у линии (точка — сама начальная)
    expect(edge('launch').attributes('data-dir')).toBe('fwd')
    expect(edge('launch').find('.sm-dot').exists()).toBe(false)
    expect(w.find('.sm-start').exists()).toBe(true)
    w.unmount()
  })

  it('схема — в натуральную величину, уже — только когда шире панели', () => {
    const w = mountDiagram()
    const layout = layoutMachine(SESSION)
    const svg = w.find('svg')
    expect(svg.attributes('viewBox')).toBe(`0 0 ${layout.w} ${layout.h}`)
    expect(svg.attributes('style')).toContain(`max-width: ${layout.w}px`)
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

  it('значок линии перехода из нескольких состояний: подробности перехода и все его источники', async () => {
    const w = mountDiagram()
    await w.find('[data-testid="sm-info-annul"]').trigger('click')
    const pop = w.find('[data-testid="sm-pop"]').text()
    expect(pop).toContain('Аннулировать сессию')
    expect(pop).toContain('в работе, на утверждении, утверждена')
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

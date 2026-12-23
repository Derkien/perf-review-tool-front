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

// цикл ревью (D28): цепочка семи стадий — слева направо шире панели, машина рисуется
// сверху вниз; отмена — из каждой активной стадии, возврат — обратно в подготовку
const STAGES = ['preparation', 'self-review', 'peer-review', 'leader-assessment',
                'calibration', 'decision', 'closed']
const STAGE_LABELS = ['подготовка', 'сбор ачивок', 'оценки пиров', 'предоценки руководителей',
                      'калибровки', 'решения', 'закрыт']
const NEXT = ['Начать сбор ачивок', 'Начать оценки пиров', 'Начать предоценки руководителей',
              'Начать калибровки', 'Перейти к решениям', 'Закрыть цикл']
const CYCLE: StateMachine = {
  type: 'review_cycle', title: 'Цикл ревью', description: 'стадии цикла перф-ревью',
  places: [...STAGES.map((s, i) => place(s, STAGE_LABELS[i]!)),
           place('cancelled', 'отменён'), place('imported', 'импортирован')],
  transitions: [
    tr('create', 'Создать цикл', [], 'preparation'),
    ...STAGES.slice(0, -1).map((s, i) => tr(`next${i}`, NEXT[i]!, [s], STAGES[i + 1]!)),
    tr('cancel', 'Отменить цикл', STAGES.slice(0, -1), 'cancelled'),
    tr('reopen', 'Вернуть в подготовку', ['cancelled'], 'preparation'),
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

// инварианты любой раскладки — слева направо и сверху вниз
/** линия начинается на границе источника и заканчивается на границе цели */
function bordersOnNodes(layout: DiagramLayout): void {
  for (const e of layout.edges) {
    if (e.src !== null) expect(onBorder(e.points[0]!, boxOf(layout, e.src)), `${e.key}: начало`).toBe(true)
    expect(onBorder(e.points.at(-1)!, boxOf(layout, e.dst)), `${e.key}: конец`).toBe(true)
  }
}
/** концы линий на одной грани узла — вразрядку, а не одна точка на несколько стрелок */
function portsApart(layout: DiagramLayout): void {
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
}
/** плашка подписи — на своей линии и не наезжает на узлы, чужие плашки и чужие линии */
function labelsClean(layout: DiagramLayout, curves: Map<DiagramEdge, Pt[]>): void {
  const nodes = nodeBoxes(layout)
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
    expect(inside(e.points[0]!, box, -2), `${e.key}: плашка накрыла начало`).toBe(false)
    expect(inside(e.points.at(-1)!, box, -2), `${e.key}: плашка накрыла конец`).toBe(false)
  }
}
/** линии не сливаются: нет общего участка; линия не проходит сквозь состояния */
function linesDistinct(layout: DiagramLayout, curves: Map<DiagramEdge, Pt[]>): void {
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
}
/** схема вмещает всё нарисованное: линии, плашки, состояния, начальную точку */
function fitsAll(layout: DiagramLayout): void {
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
}
const curvesOf = (layout: DiagramLayout): Map<DiagramEdge, Pt[]> =>
  new Map(layout.edges.map((e) => [e, sample(e.d)]))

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
    bordersOnNodes(layout)
  })

  it('концы линий на одной грани узла — вразрядку, а не одна точка на несколько стрелок', () => {
    portsApart(layout)
  })

  it('плашка подписи — на своей линии и не наезжает на узлы, чужие плашки и чужие линии', () => {
    labelsClean(layout, curvesOf(layout))
  })

  it('линии не сливаются: нет общего участка; линия не проходит сквозь состояния', () => {
    linesDistinct(layout, curvesOf(layout))
  })

  it('схема вмещает всё нарисованное: линии, плашки, состояния, начальную точку', () => {
    fitsAll(layout)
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

describe('длинная цепочка — сверху вниз (цикл ревью; заказчик 18.12: та же тулза)', () => {
  const layout = layoutMachine(CYCLE)
  const node = (name: string): Box => boxOf(layout, name)
  const byName = (name: string): DiagramEdge =>
    layout.edges.find((e) => e.items.some((t) => t.name === name))!
  const chain = STAGES.map(node)

  it('слева направо цепочка не влезает в панель — машина рисуется сверху вниз', () => {
    // порог — между самой широкой машиной слева направо и этой
    expect(layout.w).toBeLessThanOrEqual(DIAGRAM.wide)
    expect(Math.max(...chain.map((n) => n.x)) - Math.min(...chain.map((n) => n.x))).toBeLessThan(1)
    for (let i = 1; i < chain.length; i++) expect(chain[i]!.y).toBeGreaterThan(chain[i - 1]!.y)
  })

  it('основная цепочка — в один столбец: начальная точка над первым состоянием, боковые — левее', () => {
    expect(Math.abs(layout.start.x - chain[0]!.x)).toBeLessThan(1)
    expect(layout.start.y).toBeLessThan(chain[0]!.y)
    expect(node('cancelled').x).toBeLessThan(chain[0]!.x)
    // создание — вертикальная линия из начальной точки вниз, в первое состояние
    const create = byName('create')
    expect(create.points.every((p) => Math.abs(p.x - layout.start.x) < 0.6)).toBe(true)
    expect(create.points.at(-1)!.y).toBeCloseTo(chain[0]!.y - DIAGRAM.nodeH / 2, 0)
  })

  it('возврат — назад по схеме (снизу вверх, пунктир); отмена из любой стадии — вперёд', () => {
    for (const e of layout.edges) {
      expect(e.back).toBe(e.src !== null && node(e.src).y > node(e.dst).y)
    }
    expect(layout.edges.filter((e) => e.back).map((e) => e.key)).toEqual(['cancelled>preparation'])
  })

  it('линии одной грани идут вдоль ряда узла вразрядку: отмена и возврат у первой стадии не сливаются', () => {
    const cancel = byName('cancel')
    const reopen = byName('reopen')
    const face = node('preparation').x - node('preparation').w / 2
    // обе — на левой грани; возврат входит выше выхода отмены, на шаг концов
    expect(Math.abs(cancel.points[0]!.x - face)).toBeLessThan(0.6)
    expect(Math.abs(reopen.points.at(-1)!.x - face)).toBeLessThan(0.6)
    expect(cancel.points[0]!.y - reopen.points.at(-1)!.y).toBeGreaterThanOrEqual(DIAGRAM.portGap - 0.6)
    // ноги — вдоль ряда (вторая точка на уровне порта) и поворачивают каждая в свою колонну:
    // колонна отмены — ближе, колонна возврата — дальше
    expect(cancel.points[1]!.y).toBeCloseTo(cancel.points[0]!.y, 0)
    expect(reopen.points.at(-2)!.y).toBeCloseTo(reopen.points.at(-1)!.y, 0)
    expect(cancel.points[1]!.x).toBeGreaterThan(reopen.points.at(-2)!.x)
  })

  it('отмена — отдельная линия из каждой активной стадии, все входят в «отменён» вразрядку', () => {
    const cancels = layout.edges.filter((e) => e.items[0]!.name === 'cancel')
    expect(cancels.map((e) => e.src)).toEqual(STAGES.slice(0, -1))
    const ends = cancels.map((e) => e.points.at(-1)!)
    for (let i = 1; i < ends.length; i++) {
      expect(dist(ends[i - 1]!, ends[i]!)).toBeGreaterThanOrEqual(DIAGRAM.portGap / 2)
    }
  })

  it('инварианты те же, что слева направо: границы, концы вразрядку, плашки, линии не сливаются, всё вмещается', () => {
    const curves = curvesOf(layout)
    bordersOnNodes(layout)
    portsApart(layout)
    labelsClean(layout, curves)
    linesDistinct(layout, curves)
    fitsAll(layout)
  })

  it('значки перехода: плашка шире на гейт и задания', () => {
    const plain = layoutMachine(CYCLE).edges.find((e) => e.key === 'preparation>self-review')!
    const marked = layoutMachine({
      ...CYCLE,
      transitions: CYCLE.transitions.map((t) => t.name === 'next0'
        ? { ...t, gate: 'ачивки у всех', gate_enabled: false, assignments: 'карточка селф-ревью' } : t),
    }).edges.find((e) => e.key === 'preparation>self-review')!
    expect(plain.gate).toBeNull()
    expect(plain.assignments).toBe(false)
    expect(marked.gate).toBe(false)
    expect(marked.assignments).toBe(true)
    expect(marked.label.w - plain.label.w).toBeCloseTo(2 * DIAGRAM.badgeW, 0)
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

  it('значки перехода в плашке линии: гейт (включён — янтарный, выключен — серый) и задания; клик — попап с состоянием гейта', async () => {
    const w = mount(StateMachineDiagram, {
      props: { machine: { ...CYCLE, transitions: CYCLE.transitions.map((t) => {
        if (t.name === 'next0') return { ...t, assignments: 'карточка селф-ревью' }
        if (t.name === 'next1') return { ...t, gate: 'ачивки у всех', gate_enabled: false }
        if (t.name === 'next2') return { ...t, gate: 'предоценки у всех', gate_enabled: true }
        return t
      }) } },
      attachTo: document.body,
    })
    const badge = (kind: string, name: string) => w.find(`[data-testid="sm-badge-${kind}-${name}"]`)
    // создание и отмена — без гейта и заданий: значков нет
    expect(w.findAll('[data-testid^="sm-badge-"]')).toHaveLength(3)
    expect(badge('assignments', 'next0').exists()).toBe(true)
    expect(badge('gate', 'next1').attributes('data-on')).toBe('false')
    expect(badge('gate', 'next2').attributes('data-on')).toBe('true')
    expect(badge('gate', 'next0').exists()).toBe(false)
    expect(badge('assignments', 'next1').exists()).toBe(false)
    expect(badge('assignments', 'create').exists()).toBe(false)
    // значок — настоящий SVG (иначе браузер его не рисует) с подсказкой при наведении —
    // теми же словами, что подписи в легенде
    expect(badge('gate', 'next1').element.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(badge('gate', 'next1').find('title').text()).toBe('Гейт выключен: условие не проверяется')
    expect(badge('gate', 'next2').find('title').text())
      .toBe('Гейт включён\n\nПереход заблокирован, пока условие не выполнено')
    expect(badge('assignments', 'next0').find('title').text()).toBe('Переход создаёт задания')
    // значок — как значок i: открывает попап перехода; в попапе — состояние гейта
    await badge('gate', 'next1').trigger('click')
    const pop = w.find('[data-testid="sm-pop-next1"]').text()
    expect(pop).toContain('Гейт «ачивки у всех»')
    expect(pop).toContain('выключен: условие не проверяется')
    // у перехода без гейта строки о гейте нет
    expect(w.find('[data-testid="sm-gate-next0"]').exists()).toBe(false)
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

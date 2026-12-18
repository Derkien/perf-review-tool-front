/** Раскладка графика стейт-машины из каталога (openspec entity-state-transitions-journal,
 *  D27, D28; компонент — StateMachineDiagram). Колонки состояний и маршруты линий считает
 *  библиотека dagre (`@dagrejs/dagre`): слева направо, а длинная цепочка — сверху вниз
 *  (иначе схема не влезает в панель). Линия — одна пара «источник → цель», переходы
 *  одной пары — одна линия (подпись — первый переход и «+N», подробности всех — по
 *  значку); создание — из начальной точки; возврат (цель назад по оси схемы) — пунктиром.
 *  Поверх раскладки: концы линий разведены по граням узлов (у каждой свой выход и свой
 *  вход), линия сглажена, плашка подписи стоит на своей линии и не перекрывается чужими
 *  линиями и узлами. Действия без смены состояния (`to` пуст или равен каждому
 *  источнику) — отдельным списком. */
import * as dagre from '@dagrejs/dagre'
import type { GraphLabel } from '@dagrejs/dagre'
import type { StateMachine } from '../api/endpoints'
import { wrapText } from './text'

export type MachineTransition = StateMachine['transitions'][number]
export type MachinePlace = StateMachine['places'][number]
export type Pt = { x: number; y: number }

/** размеры в единицах viewBox = px (масштаб — шириной контейнера) */
export const DIAGRAM = {
  nodeH: 56, lineH: 13,
  /** ширина символа по замеру в браузере: подпись линии (10.5px), подпись узла (12px,
   *  полужирная) */
  charW: 6.8, nodeCharW: 7.5,
  /** перенос по словам (слово длиннее — строкой целиком): подпись линии, подпись узла */
  labelChars: 12, nodeChars: 18,
  /** поле узла вокруг подписи; место значка i и одного значка перехода (гейт, задания)
   *  в плашке подписи линии */
  nodePad: 26, iconW: 26, badgeW: 16,
  nodeMinW: 92, nodeMaxW: 150,
  /** начальная точка (сущности ещё нет) */
  start: 14,
  /** шаг концов линий, разводимых по одной грани узла (наконечники не слипаются) */
  portGap: 20,
  /** зазор плашки подписи от узлов, других плашек и чужих линий */
  labelGap: 6,
  /** поле схемы вокруг всего нарисованного */
  pad: 8,
  /** шире — сверху вниз: слева направо схема не влезает в панель без нечитаемого масштаба */
  wide: 1500,
  /** касательная в изломе линии (сверху вниз): длиннее — сплайн вылезает за маршрут
   *  и угол выходит «вялым» */
  turnReach: 10,
} as const

export type DiagramEdge = {
  /** `источник>цель` */
  key: string
  /** все переходы линии через запятую (доступное имя значка) */
  title: string
  /** переходы линии: все идут из src в dst */
  items: MachineTransition[]
  /** null — создание */
  src: string | null
  dst: string
  /** опорные точки: первая — на источнике, последняя — на цели */
  points: Pt[]
  d: string
  lines: string[]
  /** плашка подписи на линии: центр и размер */
  label: { x: number; y: number; w: number; h: number }
  /** возврат: цель назад по оси схемы (пунктир) */
  back: boolean
  /** значки в плашке: переход линии за гейтом (включён ли он — по настройкам домена;
   *  гейта нет — null) и создаёт задания */
  gate: boolean | null
  assignments: boolean
}
export type DiagramNode = {
  name: string; label: string; lines: string[]; x: number; y: number; w: number
  /** состояние без выходов со сменой — конечное (жирная рамка) */
  final: boolean
}
export type DiagramLayout = {
  nodes: DiagramNode[]; edges: DiagramEdge[]; noChange: MachineTransition[]
  start: Pt; w: number; h: number
}

/** переход со сменой состояния: создание (из ничего) либо меняет статус хотя бы из
 *  одного своего источника */
export const changesState = (t: MachineTransition): boolean =>
  t.to !== null && (t.from.length === 0 || t.from.some((s) => s !== t.to))

const START = '__start'
type Box = { x: number; y: number; w: number; h: number }
type Side = 'left' | 'right' | 'top' | 'bottom'
/** наружная нормаль грани */
const OUT: Record<Side, Pt> = {
  right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
}
const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
/** сторона коробки, на которой лежит точка её границы */
const sideOf = (b: Box, p: Pt): Side => {
  const dx = (p.x - b.x) / (b.w / 2), dy = (p.y - b.y) / (b.h / 2)
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'bottom' : 'top')
}
const r = (v: number): number => Math.round(v)
const f = (p: Pt): string => `${r(p.x)} ${r(p.y)}`
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
/** коробки пересекаются (margin — требуемый зазор) */
const hit = (a: Box, b: Box, margin: number): boolean =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + margin && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + margin
const within = (p: Pt, b: Box, margin: number): boolean =>
  Math.abs(p.x - b.x) < b.w / 2 - margin && Math.abs(p.y - b.y) < b.h / 2 - margin

/** концы линий на одной грани узла — вразрядку: иначе несколько стрелок сходятся в одну
 *  точку (заказчик 18.12). Порядок вдоль грани — по направлению линии: верхняя линия —
 *  верхняя точка. Сверху вниз (`turned`) нога линии у узла идёт вдоль ряда узла, и у
 *  линий одной грани координаты соседних точек совпадают — тогда направление — угол
 *  от нормали грани: линия, идущая дальше вдоль ряда, — выше. Одиночный конец остаётся
 *  там, куда пришла линия. Возвращает сторону входа каждой линии */
function spreadPorts(edges: DiagramEdge[], boxOf: (name: string) => Box,
                     turned: boolean): Map<DiagramEdge, Side> {
  type End = { e: DiagramEdge; box: Box; side: Side; along: number; isOut: boolean }
  // соседняя опорная точка линии (её разводка не трогает) задаёт направление от узла
  const end = (e: DiagramEdge, box: Box, p: Pt, next: Pt, isOut: boolean): End => {
    const side = sideOf(box, p)
    const vertical = side === 'left' || side === 'right'
    return {
      e, box, side, isOut,
      along: vertical ? (turned ? Math.atan2(next.y - box.y, Math.abs(next.x - box.x)) : next.y)
                      : next.x,
    }
  }
  const ends = edges.flatMap((e) => [
    ...(e.src === null ? [] : [end(e, boxOf(e.src), e.points[0]!, e.points[1]!, true)]),
    end(e, boxOf(e.dst), e.points.at(-1)!, e.points.at(-2)!, false),
  ])
  const groups = new Map<string, End[]>()
  for (const u of ends) {
    const key = `${u.box.x}|${u.box.y}|${u.side}`
    groups.set(key, [...(groups.get(key) ?? []), u])
  }
  for (const list of groups.values()) {
    const { box, side } = list[0]!
    const vertical = side === 'left' || side === 'right'
    const axis = vertical ? 'y' : 'x'
    const len = vertical ? box.h : box.w
    // отступ от углов — радиус скругления: точка остаётся на прямой части грани
    const inset = Math.min(14, len / 2 - 3)
    const put = (u: End, c: number): void => {
      const p: Pt = vertical
        ? { x: side === 'left' ? box.x - box.w / 2 : box.x + box.w / 2, y: c }
        : { x: c, y: side === 'top' ? box.y - box.h / 2 : box.y + box.h / 2 }
      if (u.isOut) u.e.points[0] = p
      else u.e.points[u.e.points.length - 1] = p
    }
    if (list.length === 1) {
      const u = list[0]!
      const at = (u.isOut ? u.e.points[0] : u.e.points.at(-1)!)[axis]
      put(u, Math.max(box[axis] - len / 2 + inset, Math.min(box[axis] + len / 2 - inset, at)))
      continue
    }
    const sorted = [...list].sort((a, b) => a.along - b.along)
    const gap = Math.min(DIAGRAM.portGap, (len - 2 * inset) / (sorted.length - 1))
    sorted.forEach((u, k) => put(u, box[axis] + (k - (sorted.length - 1) / 2) * gap))
  }
  return new Map(ends.filter((u) => !u.isOut).map((u) => [u.e, u.side]))
}

/** сглаженная линия — кубические участки [c1, c2, конец]: у узла выходит и входит
 *  перпендикулярно грани, между опорными точками — сплайн (Catmull-Rom). Касательная у
 *  конца — не длиннее половины хода вдоль нормали: длиннее — кривая заворачивает под
 *  соседний узел. Сверху вниз (`turned`) в изломе — не длиннее turnReach и половины
 *  соседних участков: у длинной ноги сплайн вылезает за маршрут */
function curve(points: Pt[], out: Side, inn: Side, turned: boolean): Pt[][] {
  const reach = (from: Pt, to: Pt, dir: Pt): number =>
    Math.max(0, Math.min(48, ((to.x - from.x) * dir.x + (to.y - from.y) * dir.y) / 2))
  const tangents = points.map((p, i): Pt => {
    if (i === 0) {
      const k = reach(p, points[1]!, OUT[out])
      return { x: OUT[out].x * k, y: OUT[out].y * k }
    }
    if (i === points.length - 1) {
      const dir = OUT[OPPOSITE[inn]]
      const k = reach(p, points[i - 1]!, dir)
      return { x: dir.x * k, y: dir.y * k }
    }
    const v = { x: (points[i + 1]!.x - points[i - 1]!.x) / 6, y: (points[i + 1]!.y - points[i - 1]!.y) / 6 }
    const len = Math.hypot(v.x, v.y)
    const k = !turned || !len ? 1
      : Math.min(1, Math.min(DIAGRAM.turnReach, dist(points[i - 1]!, p) / 2,
                             dist(p, points[i + 1]!) / 2) / len)
    return { x: v.x * k, y: v.y * k }
  })
  return points.slice(1).map((p, i) => [
    { x: points[i]!.x + tangents[i]!.x, y: points[i]!.y + tangents[i]!.y },
    { x: p.x - tangents[i + 1]!.x, y: p.y - tangents[i + 1]!.y },
    p,
  ])
}
const toPath = (points: Pt[], segs: Pt[][]): string =>
  [`M ${f(points[0]!)}`, ...segs.map((s) => `C ${f(s[0]!)} ${f(s[1]!)} ${f(s[2]!)}`)].join(' ')

/** точки линии с шагом 1/32 участка — для проверки наездов и поиска места плашки */
function samples(points: Pt[], segs: Pt[][]): { p: Pt; normal: Pt }[] {
  const out: { p: Pt; normal: Pt }[] = []
  let from = points[0]!
  for (const s of segs) {
    for (let k = 1; k <= 32; k++) {
      const t = k / 32, u = 1 - t
      const p: Pt = {
        x: u * u * u * from.x + 3 * u * u * t * s[0]!.x + 3 * u * t * t * s[1]!.x + t * t * t * s[2]!.x,
        y: u * u * u * from.y + 3 * u * u * t * s[0]!.y + 3 * u * t * t * s[1]!.y + t * t * t * s[2]!.y,
      }
      const prev = out.at(-1)?.p ?? from
      const len = dist(prev, p) || 1
      out.push({ p, normal: { x: -(p.y - prev.y) / len, y: (p.x - prev.x) / len } })
    }
    from = s[2]!
  }
  return out
}

/** плашка подписи — на своей линии у места, которое отвела библиотека; если там её режет
 *  чужая линия или она наезжает на узел — дальше по линии, в первом свободном месте
 *  (крайний случай — рядом с линией). Большие плашки выбирают первыми */
function placeLabel(e: DiagramEdge, preferred: Pt, own: { p: Pt; normal: Pt }[],
                    lines: Map<DiagramEdge, { p: Pt; normal: Pt }[]>, nodes: Box[], placed: Box[]): void {
  const { w, h } = e.label
  const boxAt = (c: Pt): Box => ({ x: c.x, y: c.y, w, h })
  const free = (box: Box): boolean =>
    !nodes.some((n) => hit(box, n, DIAGRAM.labelGap)) && !placed.some((l) => hit(box, l, DIAGRAM.labelGap)) &&
    ![...lines].some(([o, pts]) => o !== e && pts.some((q) => within(q.p, box, -DIAGRAM.labelGap)))
  // опорная точка — ближайшая к месту библиотеки; от неё — в обе стороны
  let start = 0
  for (let i = 1; i < own.length; i++) if (dist(own[i]!.p, preferred) < dist(own[start]!.p, preferred)) start = i
  const order = own.map((_, i) => i).sort((a, b) => Math.abs(a - start) - Math.abs(b - start))
  // сначала — на линии и с запасом линии у узла (иначе от выхода до плашки — огрызок),
  // затем — на линии вплотную к концам, в крайнем случае — рядом с линией
  const tiers: [onLine: boolean, room: number][] = [[true, 28], [true, 16], [false, 16]]
  for (const [onLine, room] of tiers) {
    for (const i of order) {
      const s = own[i]!
      for (const sign of onLine ? [0] : [1, -1]) {
        const off = sign * (h / 2 + 6)
        const c: Pt = { x: s.p.x + s.normal.x * off, y: s.p.y + s.normal.y * off }
        // не накрывать свой выход и свою стрелку: половина протяжённости плашки вдоль
        // линии (у вертикальной линии — высота, у горизонтальной — ширина)
        const reach = Math.abs(s.normal.y) * w / 2 + Math.abs(s.normal.x) * h / 2
        if (dist(c, e.points[0]!) < reach + room || dist(c, e.points.at(-1)!) < reach + room) continue
        const box = boxAt(c)
        if (!free(box)) continue
        e.label.x = c.x; e.label.y = c.y
        placed.push(box)
        return
      }
    }
  }
  const s = own[start]!
  e.label.x = s.p.x; e.label.y = s.p.y
  placed.push(boxAt(s.p))
}

export function layoutMachine(machine: StateMachine): DiagramLayout {
  // слева направо — как читается цепочка; длинная цепочка — сверху вниз (иначе схема
  // шире панели и мелкая).
  // shortcut: режим «сверху вниз» выверен по формам реального каталога (цепочка с боковыми
  // линиями); синтетика с переходами «через один» и хабом из многих обратных лучей даёт
  // наезды линий и плашек — править, когда в каталоге появится машина такой формы
  const lr = build(machine, 'LR')
  return lr.w > DIAGRAM.wide ? build(machine, 'TB') : lr
}

function build(machine: StateMachine, dir: 'LR' | 'TB'): DiagramLayout {
  const { nodeH, lineH, charW, nodeCharW, labelChars, nodeChars, nodePad, iconW, badgeW,
          nodeMinW, nodeMaxW, start: START_SIZE, pad } = DIAGRAM
  const turned = dir === 'TB'
  // координата вдоль схемы: возврат — цель назад по ней
  const axis = dir === 'LR' ? 'x' : 'y'

  // линии: одна пара «источник → цель»; без смены состояния — отдельно
  const groups = new Map<string, DiagramEdge>()
  const noChange: MachineTransition[] = []
  for (const t of machine.transitions) {
    if (!changesState(t)) { noChange.push(t); continue }
    const src = t.from.filter((s) => s !== t.to) // «сам в себя» — смены состояния нет
    for (const s of src.length ? src : [null]) {
      const key = `${s}>${t.to}`
      const e = groups.get(key) ?? {
        key, title: '', items: [], src: s, dst: t.to as string, points: [], d: '', lines: [],
        label: { x: 0, y: 0, w: 0, h: 0 }, back: false, gate: null, assignments: false,
      }
      e.items.push(t)
      groups.set(key, e)
    }
  }
  const edges = [...groups.values()]
  const nodes: DiagramNode[] = machine.places.map((p) => {
    const lines = wrapText(p.label, nodeChars)
    const w = Math.max(nodeMinW, Math.min(nodeMaxW,
      Math.max(...lines.map((l) => l.length)) * nodeCharW + nodePad))
    return { name: p.name, label: p.label, lines, x: 0, y: 0, w, final: !edges.some((e) => e.src === p.name) }
  })

  const g = new dagre.graphlib.Graph({ multigraph: true })
  const graph: GraphLabel = { rankdir: dir, nodesep: 30, ranksep: 40 }
  // сверху вниз — с перевесом вправо (align UR): основная цепочка — в один столбец,
  // боковые линии левее; без перевеса библиотека кладёт цепочку лесенкой
  if (turned) graph.align = 'UR'
  g.setGraph(graph)
  g.setNode(START, { width: START_SIZE, height: START_SIZE })
  for (const n of nodes) g.setNode(n.name, { width: n.w, height: nodeH })
  for (const e of edges) {
    // несколько переходов на одной линии: название первого и число остальных — плашка
    // со всеми названиями была размером с узел и перекрывала соседние линии
    const [first, ...rest] = e.items
    e.lines = wrapText(rest.length ? `${first!.label} +${rest.length}` : first!.label, labelChars)
    // значки в плашке: гейт (включён ли — по настройкам домена) и задания — какие есть
    // у переходов линии
    e.gate = e.items.find((t) => t.gate)?.gate_enabled ?? null
    e.assignments = e.items.some((t) => t.assignments)
    e.label.w = Math.max(...e.lines.map((l) => l.length)) * charW + iconW
      + badgeW * (Number(e.gate !== null) + Number(e.assignments))
    e.label.h = e.lines.length * lineH + 8
    g.setEdge(e.src ?? START, e.dst, { width: e.label.w, height: e.label.h }, e.key)
  }
  dagre.layout(g)

  const at = (name: string): Pt => {
    const v = g.node(name) as { x: number; y: number }
    return { x: v.x, y: v.y }
  }
  for (const n of nodes) Object.assign(n, at(n.name))
  const start = at(START)
  for (const e of edges) {
    const { points } = g.edge(e.src ?? START, e.dst, e.key) as { points: Pt[]; x: number }
    e.points = points.map((p) => ({ x: p.x, y: p.y }))
    e.back = e.src !== null && at(e.src)[axis] > at(e.dst)[axis]
    e.title = e.items.map((t) => t.label).join(', ')
  }

  const boxOf = (name: string): Box => {
    if (name === START) return { ...start, w: START_SIZE, h: START_SIZE }
    const n = nodes.find((x) => x.name === name)!
    return { x: n.x, y: n.y, w: n.w, h: nodeH }
  }
  const ins = spreadPorts(edges, boxOf, turned)
  // сверху вниз: нога линии у узла идёт вдоль ряда узла и заворачивает в свою колонну —
  // иначе линии одной грани (отмена и возврат у первого состояния) веером сливаются
  if (turned) for (const e of edges) {
    const [first, second] = e.points
    if (Math.abs(first!.x - second!.x) >= 1) e.points.splice(1, 0, { x: second!.x, y: first!.y })
    const last = e.points.at(-1)!, prev = e.points.at(-2)!
    if (Math.abs(last.x - prev.x) >= 1) e.points.splice(e.points.length - 1, 0, { x: prev.x, y: last.y })
  }
  // создание выходит из начальной точки вперёд по схеме
  const out = (e: DiagramEdge): Side => (e.src === null ? (turned ? 'bottom' : 'right')
    : sideOf(boxOf(e.src), e.points[0]!))
  const segs = new Map(edges.map((e) => [e, curve(e.points, out(e), ins.get(e)!, turned)]))
  const lines = new Map([...segs].map(([e, s]) => [e, samples(e.points, s)]))

  // плашки подписей: сперва крупные — у них меньше свободных мест
  const nodeBoxes = nodes.map((n) => boxOf(n.name))
  const placed: Box[] = []
  for (const e of [...edges].sort((a, b) => b.label.w * b.label.h - a.label.w * a.label.h || (a.key < b.key ? -1 : 1))) {
    const { x, y } = g.edge(e.src ?? START, e.dst, e.key) as { x: number; y: number }
    const along = axis === 'x' ? x : y
    const preferred = e.points.reduce((best, p) => Math.abs(p[axis] - along) < Math.abs(best[axis] - along) ? p : best)
    placeLabel(e, preferred, lines.get(e)!, lines, nodeBoxes, placed)
  }

  // границы схемы — по всему нарисованному (плашки и кривые выходят за сетку библиотеки)
  const xs: number[] = [], ys: number[] = []
  const add = (p: Pt): void => { xs.push(p.x); ys.push(p.y) }
  for (const b of [...nodeBoxes, ...placed]) {
    xs.push(b.x - b.w / 2, b.x + b.w / 2)
    ys.push(b.y - b.h / 2, b.y + b.h / 2)
  }
  xs.push(start.x - 7, start.x + 7)
  ys.push(start.y - 7, start.y + 7)
  for (const s of segs.values()) for (const seg of s) seg.forEach(add)
  const dx = pad - Math.min(...xs), dy = pad - Math.min(...ys)
  const move = (p: Pt): void => { p.x += dx; p.y += dy }
  for (const n of nodes) { n.x += dx; n.y += dy }
  move(start)
  for (const e of edges) {
    e.points.forEach(move)
    move(e.label)
    e.d = toPath(e.points, curve(e.points, out(e), ins.get(e)!, turned))
  }
  return {
    nodes, edges, noChange, start,
    w: r(Math.max(...xs) - Math.min(...xs) + 2 * pad), h: r(Math.max(...ys) - Math.min(...ys) + 2 * pad),
  }
}

/** переходы со сменой состояния из состояния — для попапа состояния (создание — не из состояния) */
export function outgoing(machine: StateMachine, name: string): MachineTransition[] {
  return machine.transitions.filter((t) => t.from.includes(name) && changesState(t))
}

/** где применимо действие без смены состояния */
export function whereText(machine: StateMachine, t: MachineTransition, labelOf: (name: string) => string): string {
  const names = t.from.length ? t.from : machine.places.map((p) => p.name)
  return names.length === machine.places.length
    ? 'во всех состояниях' : names.map(labelOf).join(', ')
}

/** Раскладка графика стейт-машины из каталога (openspec entity-state-transitions-journal,
 *  D21; компонент — StateMachineDiagram). Состояния — в ряд по порядку каталога, создание —
 *  из начальной точки слева; переходы вперёд — линиями над рядом, возвраты — под рядом,
 *  каждая линия — на своём ярусе.
 *  Переходы с одним набором источников и одной целью — одна линия (подписи друг под
 *  другом); действия без смены состояния (`to` пуст или равен каждому источнику) —
 *  отдельным списком. Раскладки-библиотеки нет: одна детерминированная раскладка. */
import type { StateMachine } from '../api/endpoints'
import { wrapText } from './text'

export type MachineTransition = StateMachine['transitions'][number]
export type MachinePlace = StateMachine['places'][number]

/** размеры в единицах viewBox (ширина схемы фиксирована, масштаб — шириной контейнера) */
export const DIAGRAM = {
  w: 1000, nodeW: 132, nodeH: 56, lineH: 13, charW: 5.8, pad: 10, labelChars: 22,
  /** минимальный зазор между узлами ряда; подпись узла (12px, полужирная) —
   *  ширина узла минус поля, по nodeCharW за символ */
  nodeGap: 10, nodePad: 12, nodeCharW: 7.4,
  /** исходящие линии выходят из узла правее центра, входящие входят левее — у узла
   *  полного графа (номинация) стрелка «в» и линия «из» не сливаются */
  srcDx: 20, dstDx: 20,
  /** шаг точек входа линий, приходящих в одно состояние */
  dstStep: 12,
} as const

export type DiagramEdge = {
  key: string; title: string; items: MachineTransition[]; srcIdx: number[]; srcXs: number[]
  toIdx: number
  toX: number; min: number; max: number; midX: number; back: boolean; lines: string[]; labelW: number
  level: number; d: string; labelY: number; infoX: number; infoY: number
}
export type DiagramNode = {
  name: string; label: string; lines: string[]; x: number
  /** ширина коробки: уже питча (у плотного ряда узел по максимуму наезжал на соседа) */
  w: number
  /** состояние без выходов со сменой — конечное (жирная рамка) */
  final: boolean
}
export type DiagramLayout = {
  nodes: DiagramNode[]; edges: DiagramEdge[]; noChange: MachineTransition[]
  startX: number; rowY: number; h: number
}

const r = (v: number): number => Math.round(v)
const laneH = (lines: number): number => 16 + DIAGRAM.lineH * lines

/** Ярусы линий одного направления: у каждой линии свой ярус — на одном ярусе разные линии
 *  читались как одна (заказчик 17.12); короткие ниже, длинные выше */
function assignLevels(list: DiagramEdge[]): void {
  ;[...list]
    .sort((a, b) => (a.max - a.min) - (b.max - b.min) || a.min - b.min)
    .forEach((e, level) => { e.level = level })
}

/** число строк подписи по ярусам (высота яруса — по самой многострочной его линии) */
function laneLines(list: DiagramEdge[]): number[] {
  return list.reduce<number[]>((acc, e) => {
    acc[e.level] = Math.max(acc[e.level] ?? 0, e.lines.length)
    return acc
  }, [])
}

/** центр подписи линии — в свободном промежутке вплотную к стрелке (вперёд линия приходит
 *  к входу слева, возврат — справа): подпись читается как имя входа в состояние-цель, а не
 *  как имя всей «шины» из нескольких источников; там тесно — ближайший к середине линии
 *  вмещающий промежуток; нигде не влезает — середина линии. Препятствия — вертикали самой
 *  линии (points) и линий верхних ярусов того же направления, проходящие через неё (obstacles) */
function labelCenter(points: number[], labelW: number, toX: number, back: boolean,
                     obstacles: number[] = []): number {
  const ends = [...points].sort((a, b) => a - b)
  const mid = (ends[0]! + ends[ends.length - 1]!) / 2
  const ps = [...ends, ...obstacles].sort((a, b) => a - b)
  const center = ([a, b]: readonly [number, number]) => (a + b) / 2
  const gaps = (margin: number) => ps.slice(1)
    .map((b, i): [number, number] => [ps[i]!, b])
    .filter(([a, b]) => b - a >= labelW + margin)
  const byArrow = gaps(24).find(([a, b]) => (back ? a : b) === toX)
  if (byArrow) return center(byArrow)
  const near = gaps(24).reduce<[number, number] | null>(
    (best, g) => !best || Math.abs(center(g) - mid) < Math.abs(center(best) - mid) ? g : best, null)
  return near ? center(near) : mid
}

/** переход со сменой состояния: создание (из ничего) либо меняет статус хотя бы из
 *  одного своего источника */
export const changesState = (t: MachineTransition): boolean =>
  t.to !== null && (t.from.length === 0 || t.from.some((s) => s !== t.to))

export function layoutMachine(machine: StateMachine): DiagramLayout {
  const { w: W, nodeH, lineH, charW, pad, labelChars, srcDx, dstDx,
          nodeGap, nodePad, nodeCharW } = DIAGRAM
  const places = machine.places
  const n = places.length
  const pitch = n > 1 ? Math.min(270, 760 / (n - 1)) : 0
  // узел — не шире питча минус зазор (сессия: 7 мест, питч 127 < 132); подпись узла
  // переносится по ширине узла
  const nodeW = pitch ? Math.min(DIAGRAM.nodeW, pitch - nodeGap) : DIAGRAM.nodeW
  const nodeChars = Math.floor((nodeW - nodePad) / nodeCharW)
  const start = n > 1 ? Math.max(168, (W - pitch * (n - 1)) / 2 + 40) : W / 2
  const xs = places.map((_, i) => start + i * pitch)
  const startX = r(xs[0] - nodeW / 2 - 46)
  const indexOf = (name: string): number => places.findIndex((p) => p.name === name)

  // группы линий: один набор источников + одна цель; без смены состояния — отдельно
  const groups = new Map<string, { items: MachineTransition[]; srcIdx: number[]; toIdx: number }>()
  const noChange: MachineTransition[] = []
  for (const t of machine.transitions) {
    if (!changesState(t)) { noChange.push(t); continue }
    const src = t.from.filter((s) => s !== t.to) // «сам в себя» — смены состояния нет
    const key = [...src].sort().join(',') + '>' + t.to
    const g = groups.get(key)
    if (g) g.items.push(t)
    else groups.set(key, { items: [t], srcIdx: src.map(indexOf), toIdx: indexOf(t.to as string) })
  }

  const edges: DiagramEdge[] = []
  for (const [key, g] of groups) {
    // создание — из начальной точки (источников нет)
    const srcXs = g.srcIdx.length ? g.srcIdx.map((i) => r(xs[i] + srcDx)) : [startX]
    const toX = r(xs[g.toIdx] - dstDx)
    const all = [...srcXs, toX]
    // подпись (lines, labelW) и её место (midX) — ниже, когда известны ярусы и точки входа
    edges.push({
      key, title: g.items.map((t) => t.label).join(', '), items: g.items,
      srcIdx: g.srcIdx, srcXs, toIdx: g.toIdx, toX,
      min: Math.min(...all), max: Math.max(...all), midX: 0,
      back: g.srcIdx.length > 0 && g.srcIdx.every((i) => i > g.toIdx),
      lines: [], labelW: 0, level: 0, d: '', labelY: 0, infoX: 0, infoY: 0,
    })
  }

  assignLevels(edges.filter((e) => !e.back))
  assignLevels(edges.filter((e) => e.back))

  // линии, приходящие в одно состояние с одной стороны ряда, входят в разных точках
  // (иначе — одна стрелка на несколько переходов); нижний ярус — ближе к центру узла
  const drops = new Map<string, number>()
  for (const e of [...edges].sort((a, b) => a.level - b.level)) {
    const key = `${e.back}${e.toIdx}`
    const k = drops.get(key) ?? 0
    drops.set(key, k + 1)
    e.toX -= k * DIAGRAM.dstStep
  }
  for (const e of edges) {
    e.min = Math.min(...e.srcXs, e.toX)
    e.max = Math.max(...e.srcXs, e.toX)
    // вертикали линий верхних ярусов того же направления проходят через эту линию —
    // подпись обходит и их
    const crossing = edges.filter((o) => o !== e && o.back === e.back && o.level > e.level)
      .flatMap((o) => [...o.srcXs, o.toX]).filter((x) => x > e.min && x < e.max)
    // подпись — не шире самого широкого свободного промежутка линии: у короткой линии
    // (сессия: семь состояний, соседние — 87 единиц) длинная подпись ложилась на ствол и
    // стрелку; слово длиннее предела переноса — строкой целиком
    const ps = [...e.srcXs, e.toX, ...crossing].sort((a, b) => a - b)
    const widest = Math.max(...ps.slice(1).map((b, i) => b - ps[i]!))
    const chars = Math.max(6, Math.min(labelChars, Math.floor((widest - 24) / charW)))
    e.lines = e.items.flatMap((t) => wrapText(t.label, chars))
    e.labelW = Math.max(...e.lines.map((l) => l.length)) * charW
    e.midX = r(labelCenter([...e.srcXs, e.toX], e.labelW, e.toX, e.back, crossing))
  }
  const topLines = laneLines(edges.filter((e) => !e.back))
  const botLines = laneLines(edges.filter((e) => e.back))
  const cum = (lines: number[], upTo: number): number =>
    lines.slice(0, upTo + 1).reduce((s, l) => s + laneH(l), 0)
  const half = nodeH / 2
  const nodeTop = pad + topLines.reduce((s, l) => s + laneH(l), 0)
  const nodeBot = nodeTop + nodeH

  for (const e of edges) {
    const y = e.back ? nodeBot + cum(botLines, e.level) : nodeTop - cum(topLines, e.level)
    if (!e.back) {
      e.d = [
        // создание выходит из верха начальной точки
        ...e.srcXs.map((x) => `M ${x} ${x === startX ? nodeTop + half - 8 : nodeTop} V ${y}`),
        `M ${e.min} ${y} H ${e.max}`,
        `M ${e.toX} ${y} V ${nodeTop - 5}`,
      ].join(' ')
      // подпись под линией — в пространстве своего уровня
      e.labelY = y + lineH
    } else {
      e.d = [
        ...e.srcXs.map((x) => `M ${x} ${nodeBot} V ${y}`),
        `M ${e.min} ${y} H ${e.max}`,
        `M ${e.toX} ${y} V ${nodeBot + 5}`,
      ].join(' ')
      // подпись над линией
      e.labelY = y - 6 - lineH * (e.lines.length - 1)
    }
    // значок i — на самой линии у конца подписи со стороны стрелки: над текстом ему в узких
    // линиях нет места (сессия), а в пределах подписи вертикалей нет по построению
    e.infoX = r(e.back ? e.midX - e.labelW / 2 + 6 : e.midX + e.labelW / 2 - 6)
    e.infoY = y
  }

  const belowH = botLines.reduce((s, l) => s + laneH(l), 0)
  const nodes: DiagramNode[] = places.map((p, i) => ({
    name: p.name, label: p.label, lines: wrapText(p.label, nodeChars), x: r(xs[i]), w: r(nodeW),
    final: !edges.some((e) => e.srcIdx.includes(i)),
  }))
  return { nodes, edges, noChange, startX, rowY: nodeTop + half, h: nodeBot + belowH + pad }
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

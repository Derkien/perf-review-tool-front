/** Раскладка графика стейт-машины из каталога (openspec entity-state-transitions-journal,
 *  D21; компонент — StateMachineDiagram). Состояния — в ряд по порядку каталога, создание —
 *  из начальной точки слева; переходы вперёд — линиями над рядом, возвраты — под рядом.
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
} as const

export type DiagramEdge = {
  key: string; title: string; items: MachineTransition[]; srcIdx: number[]; srcXs: number[]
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

/** уровни линий одного направления: линия занимает первый уровень, где её отрезок
 *  не пересекает отрезки уже поставленных; короткие ставятся первыми.
 *  Возвращает число строк подписи по уровням */
function assignLevels(list: DiagramEdge[]): number[] {
  const lanes: DiagramEdge[][] = []
  ;[...list].sort((a, b) => (a.max - a.min) - (b.max - b.min)).forEach((e) => {
    let l = 0
    while (lanes[l]?.some((o) => e.min < o.max && o.min < e.max)) l++
    ;(lanes[l] ??= []).push(e)
    e.level = l
  })
  return lanes.map((lane) => Math.max(...lane.map((e) => e.lines.length)))
}

/** центр подписи линии: середина промежутка между точками входа/выхода, вмещающего
 *  подпись и ближайшего к середине линии, — вертикали соседних линий не режут текст;
 *  тесно (создание) — середина линии */
function labelCenter(points: number[], labelW: number): number {
  const ps = [...points].sort((a, b) => a - b)
  const mid = (ps[0] + ps[ps.length - 1]) / 2
  let best = mid
  let bestDist = Infinity
  for (let i = 0; i < ps.length - 1; i++) {
    const gap = ps[i + 1] - ps[i]
    if (gap < labelW + 24) continue
    const c = ps[i] + gap / 2
    if (Math.abs(c - mid) < bestDist) { best = c; bestDist = Math.abs(c - mid) }
  }
  return best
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
    const lines = g.items.flatMap((t) => wrapText(t.label, labelChars))
    const labelW = Math.max(...lines.map((l) => l.length)) * charW
    edges.push({
      key, title: g.items.map((t) => t.label).join(', '), items: g.items,
      srcIdx: g.srcIdx, srcXs, toX,
      min: Math.min(...all), max: Math.max(...all), midX: r(labelCenter(all, labelW)),
      back: g.srcIdx.length > 0 && g.srcIdx.every((i) => i > g.toIdx),
      lines, labelW, level: 0, d: '', labelY: 0, infoX: 0, infoY: 0,
    })
  }

  const topLines = assignLevels(edges.filter((e) => !e.back))
  const botLines = assignLevels(edges.filter((e) => e.back))
  const cum = (lines: number[], upTo: number): number =>
    lines.slice(0, upTo + 1).reduce((s, l) => s + laneH(l), 0)
  const half = nodeH / 2
  const nodeTop = pad + topLines.reduce((s, l) => s + laneH(l), 0)
  const nodeBot = nodeTop + nodeH

  for (const e of edges) {
    e.infoX = r(e.midX + e.labelW / 2 + 11)
    if (!e.back) {
      const y = nodeTop - cum(topLines, e.level)
      e.d = [
        // создание выходит из верха начальной точки
        ...e.srcXs.map((x) => `M ${x} ${x === startX ? nodeTop + half - 8 : nodeTop} V ${y}`),
        `M ${e.min} ${y} H ${e.max}`,
        `M ${e.toX} ${y} V ${nodeTop - 5}`,
      ].join(' ')
      // подпись под линией — в пространстве своего уровня
      e.labelY = y + lineH
      e.infoY = y + 9
    } else {
      const y = nodeBot + cum(botLines, e.level)
      e.d = [
        ...e.srcXs.map((x) => `M ${x} ${nodeBot} V ${y}`),
        `M ${e.min} ${y} H ${e.max}`,
        `M ${e.toX} ${y} V ${nodeBot + 5}`,
      ].join(' ')
      // подпись над линией
      e.labelY = y - 6 - lineH * (e.lines.length - 1)
      e.infoY = e.labelY - 3.5
    }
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

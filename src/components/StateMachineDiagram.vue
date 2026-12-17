<template>
  <!-- График стейт-машины из каталога (openspec entity-state-transitions-journal, D27,
       D28): раскладка — domain/stateDiagram на библиотеке dagre (линия — «источник →
       цель», возвраты — пунктиром, длинная цепочка — сверху вниз, «без смены состояния» —
       списком); здесь только SVG и попапы. Значок i — попап с пояснением; попап общий для
       схем раздела (useSvgPopover) -->
  <div ref="hostEl" class="sm-diagram" data-testid="sm-diagram">
    <!-- натуральный размер (единица viewBox = px); уже только когда схема шире панели -->
    <svg :viewBox="`0 0 ${layout.w} ${layout.h}`" :style="{ maxWidth: `${layout.w}px` }" class="sm-svg"
         role="img" :aria-label="`Схема переходов: ${machine.title}`">
      <defs>
        <marker id="sm-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
        </marker>
      </defs>

      <g v-for="e in layout.edges" :key="e.key" class="sm-edge" :class="{ back: e.back }"
         :data-dir="e.back ? 'back' : 'fwd'" :data-from="e.src ?? ''"
         :data-testid="`sm-edge-${e.items.map((t) => t.name).join('+')}`">
        <path :d="e.d" fill="none" marker-end="url(#sm-arrow)" />
        <!-- начало линии — точка на грани узла-источника (конец — стрелка); создание выходит
             из начальной точки — там точка уже есть -->
        <circle v-if="e.src !== null" :cx="e.points[0]!.x" :cy="e.points[0]!.y" r="3.5" class="sm-dot" />
        <!-- плашка подписи на линии: текст, значки перехода, значок i у правого края -->
        <rect :x="e.label.x - e.label.w / 2" :y="e.label.y - e.label.h / 2" :width="e.label.w"
              :height="e.label.h" rx="8" class="sm-label-bg" />
        <text v-for="(line, i) in e.lines" :key="i" :x="e.label.x - ICON_W / 2 - BADGE_W * badges(e).length / 2"
              :y="e.label.y - (e.lines.length - 1) * LINE_H / 2 + i * LINE_H + 3.5"
              text-anchor="middle" class="sm-label">{{ line }}</text>
        <!-- значки перехода (подробности — по значку i): замок — переход за гейтом, янтарный
             замок — гейт включён, серый — выключен; галочка — переход создаёт задания -->
        <g v-for="(b, i) in badges(e)" :key="b.kind" class="sm-badge" :class="b.kind"
           :data-on="b.on" :data-testid="`sm-badge-${b.kind}-${e.items.map((t) => t.name).join('+')}`"
           :transform="`translate(${badgeX(e, i)} ${e.label.y})`" aria-hidden="true"
           @click.stop="openEdge($event, e)">
          <circle r="6" />
          <template v-if="b.kind === 'gate'">
            <rect x="-3.2" y="-1.2" width="6.4" height="5.2" rx="1" class="sm-badge-body" />
            <path d="M -2 -1.2 v -1.6 a 2 2 0 0 1 4 0 v 1.6" class="sm-badge-shackle" />
          </template>
          <text v-else y="3" text-anchor="middle" class="sm-badge-i">✓</text>
        </g>
        <g class="sm-info" role="button" tabindex="0" :aria-label="`О переходах: ${e.title}`"
           :data-testid="`sm-info-${e.items.map((t) => t.name).join('+')}`"
           @click.stop="openEdge($event, e)" @keydown.enter.space.prevent="openEdge($event, e)">
          <circle :cx="e.label.x + e.label.w / 2 - 13" :cy="e.label.y" r="6" />
          <text :x="e.label.x + e.label.w / 2 - 13" :y="e.label.y + 3" text-anchor="middle"
                class="sm-info-i">i</text>
        </g>
      </g>

      <!-- начальная точка: сущности ещё нет -->
      <circle :cx="layout.start.x" :cy="layout.start.y" r="7" class="sm-start" />

      <g v-for="n in layout.nodes" :key="n.name" class="sm-node" :class="{ final: n.final }"
         :data-testid="`sm-node-${n.name}`">
        <rect :x="n.x - n.w / 2" :y="n.y - NODE_H / 2" :width="n.w" :height="NODE_H" rx="14" />
        <text v-for="(line, i) in n.lines" :key="i" :x="n.x"
              :y="n.y - (n.lines.length - 1) * 7 + i * 14 + 4" text-anchor="middle"
              class="sm-node-label">{{ line }}</text>
        <g class="sm-info" role="button" tabindex="0" :aria-label="`О состоянии: ${n.label}`"
           :data-testid="`sm-node-info-${n.name}`"
           @click.stop="openPlace($event, n)" @keydown.enter.space.prevent="openPlace($event, n)">
          <circle :cx="n.x + n.w / 2 - 11" :cy="n.y - NODE_H / 2 + 11" r="6" />
          <text :x="n.x + n.w / 2 - 11" :y="n.y - NODE_H / 2 + 14" text-anchor="middle"
                class="sm-info-i">i</text>
        </g>
      </g>
    </svg>

    <!-- действия без смены состояния: линии на графике не дают, перечислены тут -->
    <div v-if="layout.noChange.length" class="sm-nochange" data-testid="sm-nochange">
      <span class="muted small">Без смены состояния:</span>
      <span v-for="t in layout.noChange" :key="t.name" class="sm-nc-item">
        <button type="button" class="sm-nc" :data-testid="`sm-nochange-${t.name}`"
                @click.stop="openTransition($event, [t])">{{ t.label }}</button>
        <span class="muted small">({{ whereText(machine, t, labelOf) }})</span>
      </span>
    </div>

    <!-- попап у значка (общий для схем раздела) -->
    <div v-if="pop" class="wf-pop" :style="pop.style" data-testid="sm-pop" @click.stop>
      <button class="wf-pop-x" aria-label="Закрыть" @click="close">×</button>
      <template v-if="pop.kind === 'place'">
        <div class="wf-pop-head"><b>{{ pop.place.label }}</b></div>
        <p class="wf-pop-desc">{{ pop.place.description }}</p>
        <div v-for="t in outgoing(machine, pop.place.name)" :key="t.name" class="wf-pop-tr">
          <i class="pi pi-arrow-right" />
          <div><b>{{ t.label }}</b> → {{ labelOf(t.to) }}</div>
        </div>
      </template>
      <template v-else>
        <div v-for="t in pop.items" :key="t.name" class="sm-pop-item"
             :data-testid="`sm-pop-${t.name}`">
          <p class="wf-pop-desc"><b>{{ t.label }}</b>
            <span class="muted"> · {{ t.from.map(labelOf).join(', ') || 'нет' }} → {{ t.to ? labelOf(t.to) : 'без смены' }}</span>
          </p>
          <TransitionDetails :transition="t" stacked />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import TransitionDetails from './TransitionDetails.vue'
import type { StateMachine } from '../api/endpoints'
import { DIAGRAM, layoutMachine, outgoing, whereText,
         type DiagramEdge, type DiagramNode, type MachinePlace, type MachineTransition } from '../domain/stateDiagram'
import { useSvgPopover } from '../composables/useSvgPopover'

const props = defineProps<{ machine: StateMachine }>()

const { nodeH: NODE_H, lineH: LINE_H, iconW: ICON_W, badgeW: BADGE_W } = DIAGRAM

const layout = computed(() => layoutMachine(props.machine))

const labelOf = (name: string | null): string =>
  layout.value.nodes.find((n) => n.name === name)?.label || String(name)

/** значки переходов в плашке линии — справа налево от i: гейт, задания */
const badges = (e: DiagramEdge): { kind: 'gate' | 'assignments'; on: boolean }[] => [
  ...(e.gate === null ? [] : [{ kind: 'gate' as const, on: e.gate }]),
  ...(e.assignments ? [{ kind: 'assignments' as const, on: true }] : []),
]
const badgeX = (e: DiagramEdge, i: number): number =>
  e.label.x + e.label.w / 2 - 13 - BADGE_W * (i + 1)

// --- попап: общий для схем раздела (позиция — в пикселях корня схемы) ---
type PopBody = { kind: 'place'; place: MachinePlace } | { kind: 'transition'; items: MachineTransition[] }
const hostEl = ref<HTMLElement | null>(null)
const { pop, placeAtSvg, placeAtEl, close } = useSvgPopover<PopBody>(hostEl, () => layout.value.w)

function openPlace(ev: Event, n: DiagramNode) {
  const place = props.machine.places.find((p) => p.name === n.name)
  if (place) placeAtSvg(ev, n.x + n.w / 2 - 11, n.y - NODE_H / 2 + 11, { kind: 'place', place })
}
function openEdge(ev: Event, e: DiagramEdge) {
  placeAtSvg(ev, e.label.x + e.label.w / 2 - 13, e.label.y, { kind: 'transition', items: e.items })
}
function openTransition(ev: Event, items: MachineTransition[]) {
  placeAtEl(ev, { kind: 'transition', items })
}
</script>

<style scoped>
.sm-diagram { position: relative; }
.sm-svg { width: 100%; height: auto; display: block; }
.sm-edge > path { stroke: #64748b; stroke-width: 1.6; }
.sm-edge.back > path { stroke-dasharray: 6 4; }
.sm-node rect { fill: #eff6ff; stroke: #3b82f6; stroke-width: 1.5; }
.sm-node.final rect { stroke: #1d4ed8; stroke-width: 2.5; }
.sm-node-label { font-size: 12px; fill: #1e293b; font-weight: 600; }
.sm-start { fill: #334155; }
.sm-dot { fill: #64748b; }
.sm-label-bg { fill: #ffffff; stroke: #e2e8f0; }
.sm-label { font-size: 10.5px; fill: #475569; }
.sm-info { cursor: pointer; }
.sm-info circle { fill: #e2e8f0; stroke: #94a3b8; stroke-width: 1; }
.sm-info:hover circle, .sm-info:focus circle { fill: #cbd5e1; }
.sm-info-i { font-size: 9px; font-weight: 700; fill: #334155; font-family: Georgia, serif; font-style: italic; }
/* значки перехода: янтарные — гейт включён и задания; серый замок — гейт выключен */
.sm-badge { cursor: pointer; }
.sm-badge circle { fill: #fef3c7; stroke: #d97706; stroke-width: 1; }
.sm-badge-body { fill: #92400e; }
.sm-badge-shackle { fill: none; stroke: #92400e; stroke-width: 1.3; }
.sm-badge-i { font-size: 8px; font-weight: 700; fill: #92400e; }
.sm-badge.gate[data-on="false"] circle { fill: #f1f5f9; stroke: #94a3b8; }
.sm-badge.gate[data-on="false"] .sm-badge-body { fill: #64748b; }
.sm-badge.gate[data-on="false"] .sm-badge-shackle { stroke: #64748b; }
/* Vue выкидывает пробелы между элементами по переводу строки — отбивки отступами */
.sm-nochange { margin-top: 6px; font-size: 0.82rem; line-height: 1.9; }
.sm-nochange > .muted { margin-right: 8px; }
.sm-nc-item { margin-right: 14px; white-space: nowrap; }
.sm-nc-item > .muted { margin-left: 4px; }
.sm-nc { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; color: #1e293b;
  text-decoration: underline; text-decoration-color: #cbd5e1; }
.sm-nc:hover { text-decoration-color: #2563eb; color: #2563eb; }
.sm-pop-item + .sm-pop-item { border-top: 1px solid #e2e8f0; padding-top: 8px; }
.small { font-size: 0.82rem; }
.muted { color: #64748b; }
</style>

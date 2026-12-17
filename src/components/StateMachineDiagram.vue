<template>
  <!-- График стейт-машины из каталога (openspec entity-state-transitions-journal, D21):
       раскладка — domain/stateDiagram (состояния в ряд, линии над рядом — вперёд, под —
       возвраты, «без смены состояния» — списком); здесь только SVG и попапы. Значок i —
       попап с пояснением; попап общий для схем раздела (useSvgPopover) -->
  <div ref="hostEl" class="sm-diagram" data-testid="sm-diagram">
    <svg :viewBox="`0 0 ${W} ${layout.h}`" class="sm-svg" role="img"
         :aria-label="`Схема переходов: ${machine.title}`">
      <defs>
        <marker id="sm-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
        </marker>
      </defs>

      <g v-for="e in layout.edges" :key="e.key" class="sm-edge" :data-dir="e.back ? 'back' : 'fwd'"
         :data-testid="`sm-edge-${e.items.map((t) => t.name).join('+')}`">
        <path :d="e.d" fill="none" stroke="#64748b" stroke-width="1.6" marker-end="url(#sm-arrow)" />
        <!-- начало линии — точка у грани узла-источника (конец — стрелка); создание выходит
             из начальной точки — там точка уже есть -->
        <circle v-for="x in e.srcXs.filter((s) => s !== layout.startX)" :key="`dot-${x}`" :cx="x"
                :cy="e.back ? nodeBot + 4 : nodeTop - 4" r="3.5" class="sm-dot" />
        <text v-for="(line, i) in e.lines" :key="i" :x="e.midX" :y="e.labelY + i * LINE_H"
              text-anchor="middle" class="sm-label sm-halo">{{ line }}</text>
        <g class="sm-info" role="button" tabindex="0" :aria-label="`О переходах: ${e.title}`"
           :data-testid="`sm-info-${e.items.map((t) => t.name).join('+')}`"
           @click.stop="openEdge($event, e)" @keydown.enter.space.prevent="openEdge($event, e)">
          <circle :cx="e.infoX" :cy="e.infoY" r="6" />
          <text :x="e.infoX" :y="e.infoY + 3" text-anchor="middle" class="sm-info-i">i</text>
        </g>
      </g>

      <!-- начальная точка: сущности ещё нет -->
      <circle :cx="layout.startX" :cy="layout.rowY" r="7" class="sm-start" />

      <g v-for="n in layout.nodes" :key="n.name" class="sm-node" :class="{ final: n.final }"
         :data-testid="`sm-node-${n.name}`">
        <rect :x="n.x - n.w / 2" :y="layout.rowY - NODE_H / 2" :width="n.w" :height="NODE_H"
              rx="14" />
        <text v-for="(line, i) in n.lines" :key="i" :x="n.x"
              :y="layout.rowY - (n.lines.length - 1) * 7 + i * 14 + 4" text-anchor="middle"
              class="sm-node-label">{{ line }}</text>
        <g class="sm-info" role="button" tabindex="0" :aria-label="`О состоянии: ${n.label}`"
           :data-testid="`sm-node-info-${n.name}`"
           @click.stop="openPlace($event, n)" @keydown.enter.space.prevent="openPlace($event, n)">
          <circle :cx="n.x + n.w / 2 - 11" :cy="layout.rowY - NODE_H / 2 + 11" r="6" />
          <text :x="n.x + n.w / 2 - 11" :y="layout.rowY - NODE_H / 2 + 14" text-anchor="middle"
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

const { w: W, nodeH: NODE_H, lineH: LINE_H } = DIAGRAM

const layout = computed(() => layoutMachine(props.machine))
const nodeTop = computed(() => layout.value.rowY - NODE_H / 2)
const nodeBot = computed(() => layout.value.rowY + NODE_H / 2)

const labelOf = (name: string | null): string =>
  layout.value.nodes.find((n) => n.name === name)?.label || String(name)

// --- попап: общий для схем раздела (позиция — в пикселях корня схемы) ---
type PopBody = { kind: 'place'; place: MachinePlace } | { kind: 'transition'; items: MachineTransition[] }
const hostEl = ref<HTMLElement | null>(null)
const { pop, placeAtSvg, placeAtEl, close } = useSvgPopover<PopBody>(hostEl, W)

function openPlace(ev: Event, n: DiagramNode) {
  const place = props.machine.places.find((p) => p.name === n.name)
  if (place) placeAtSvg(ev, n.x + n.w / 2 - 11, layout.value.rowY - NODE_H / 2 + 11,
                        { kind: 'place', place })
}
function openEdge(ev: Event, e: DiagramEdge) {
  placeAtSvg(ev, e.infoX, e.infoY, { kind: 'transition', items: e.items })
}
function openTransition(ev: Event, items: MachineTransition[]) {
  placeAtEl(ev, { kind: 'transition', items })
}
</script>

<style scoped>
.sm-diagram { position: relative; }
.sm-svg { width: 100%; height: auto; display: block; }
.sm-node rect { fill: #eff6ff; stroke: #3b82f6; stroke-width: 1.5; }
.sm-node.final rect { stroke: #1d4ed8; stroke-width: 2.5; }
.sm-node-label { font-size: 12px; fill: #1e293b; font-weight: 600; }
.sm-start { fill: #334155; }
.sm-dot { fill: #64748b; }
.sm-info { cursor: pointer; }
.sm-info circle { fill: #e2e8f0; stroke: #94a3b8; stroke-width: 1; }
.sm-info:hover circle, .sm-info:focus circle { fill: #cbd5e1; }
.sm-info-i { font-size: 9px; font-weight: 700; fill: #334155; font-family: Georgia, serif; font-style: italic; }
.sm-label { font-size: 10.5px; fill: #475569; }
/* белая обводка текста: читается поверх линий и узлов */
.sm-halo { paint-order: stroke; stroke: #ffffff; stroke-width: 3px; stroke-linejoin: round; }
/* Vue выкидывает пробелы между элементами по переводу строк — отбивки отступами */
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

<template>
  <!-- Кадровые события и последствия по местам (change external-hr-events): одна форма
       на предпросмотр пакета («что будет»), карточку пакета («что сделано») и превью
       «Заменить во всех местах». Названо каждое место — в том числе где менять нечего:
       администратор видит весь обход, а не только изменения -->
  <section class="hr-events" :data-testid="testid">
    <p class="hr-heading" data-testid="hr-events-heading">
      Кадровые события: <b>{{ events.length }}</b>
      <Tag v-if="pending" class="hr-pending" :value="`ждёт решений: ${pending}`" severity="warn"
           data-testid="hr-events-pending" />
    </p>
    <p class="muted small hr-note">
      {{ applied ? 'Что сделано по каждому месту, где стоял сотрудник.'
        : 'Что будет сделано по каждому месту, где стоит сотрудник.' }}
    </p>
    <article v-for="e in events" :key="`${e.kind}-${e.employee_id}`" class="hr-event"
             :data-testid="`hr-event-${e.kind}`">
      <p class="hr-event-title">
        <Tag :value="kindLabel || (e.kind === 'deactivated' ? 'Деактивация' : 'Смена руководителя')"
             :severity="kindLabel ? 'info' : e.kind === 'deactivated' ? 'warn' : 'info'" />
        <b>{{ e.employee_name }}</b>
        <span v-if="e.kind === 'manager_changed'" class="muted" data-testid="hr-event-managers">
          : {{ e.old_manager_name || 'без руководителя' }} → {{ e.new_manager_name || 'без руководителя' }}
        </span>
      </p>
      <ul class="hr-effects">
        <li v-for="x in e.effects" :key="x.place" :class="{ none: x.status === 'none' }"
            :data-testid="`hr-effect-${x.place}`">
          <Tag :value="status(x).label" :severity="status(x).severity"
               :data-testid="`hr-effect-${x.place}-status`" />
          <b>{{ x.place_title }}</b> — {{ x.summary }}
          <span v-if="x.refs.length" class="hr-refs">
            <template v-for="r in x.refs" :key="r.entity_id">
              <router-link v-if="r.employee_id && canOpenCard" class="ulink"
                           :to="{ path: `/staff/${r.employee_id}`, query: { session: r.entity_id } }">{{ r.title }}</router-link>
              <span v-else>{{ r.title }}</span>
            </template>
          </span>
        </li>
      </ul>
    </article>
  </section>
</template>

<script lang="ts">
import type { HrDecision, HrEffect } from '../api/endpoints'

/**
 * Статус последствия словами («автоматически», «уйдёт на решение», …) — общий для
 * блока и таблицы кадровых событий в обзоре мастера импорта (change external-hr-events).
 */
export function effectStatus(x: HrEffect,
  opts: { applied?: boolean; decisions?: HrDecision[] } = {}):
  { label: string; severity: 'success' | 'info' | 'warn' | 'secondary' } {
  if (x.status === 'none') return { label: 'без изменений', severity: 'secondary' }
  if (x.status === 'decision') {
    const d = opts.decisions?.find((v) => v.id === x.decision_id)
    if (!opts.applied) return { label: 'уйдёт на решение', severity: 'warn' }
    if (d?.status === 'applied') return { label: 'решение применено', severity: 'success' }
    if (d?.status === 'skipped') return { label: 'решение пропущено', severity: 'secondary' }
    return { label: 'ждёт решения', severity: 'warn' }
  }
  return opts.applied ? { label: 'выполнено', severity: 'success' }
    : { label: 'автоматически', severity: 'info' }
}
</script>

<script setup lang="ts">
import Tag from 'primevue/tag'
import { useAuth } from '../stores/auth'
import type { HrEvent } from '../api/endpoints'

const props = withDefaults(defineProps<{
  events: HrEvent[]
  /** ждёт решений администратора (ручной привод) */
  pending?: number
  /** пакет применён: статусы читаются как «сделано»; иначе — «будет» */
  applied?: boolean
  /** решения по этим событиям — судьба ждущего последствия читается из них */
  decisions?: HrDecision[]
  /** название события вместо ярлыка вида: у «Заменить во всех местах» событие
   *  синтетическое («деактивирован»), а кадры не меняются — «Деактивация» врала бы */
  kindLabel?: string
  testid?: string
}>(), { pending: 0, applied: false, decisions: () => [], testid: 'hr-events' })

const auth = useAuth()
/** ссылка на сессию ведёт в карточку сотрудника — открывать её может не каждый читатель аудита */
const canOpenCard = auth.can('ROLE_V_EMPLOYEE_ANY')

function status(x: HrEffect): { label: string; severity: 'success' | 'info' | 'warn' | 'secondary' } {
  return effectStatus(x, { applied: props.applied, decisions: props.decisions })
}
</script>

<style scoped>
.hr-events { margin: 10px 0 14px; font-size: 0.9rem; }
.hr-heading { margin: 0 0 2px; display: flex; gap: 8px; align-items: center; }
.hr-note { margin: 0 0 8px; }
/* событие — карточка на подложке: текст не ближе 12 px к границе (К2) */
.hr-event { background: var(--t-surface-alt-2); border-radius: 8px; padding: 12px; }
.hr-event + .hr-event { margin-top: 8px; }
.hr-event-title { margin: 0 0 4px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.hr-effects { margin: 0; padding-left: 4px; list-style: none; }
.hr-effects li { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; padding: 3px 0; }
.hr-effects li.none { color: var(--t-text-subtle); }
.hr-effects li.none b { color: var(--t-text-subtle); font-weight: 500; }
.hr-refs { display: inline-flex; gap: 10px; flex-wrap: wrap; }
</style>

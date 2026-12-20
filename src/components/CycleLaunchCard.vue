<template>
  <!-- Карточка запуска цикла (/admin/cycle-launch/:id): настройки цикла, числа
       состава, результат проверки на момент запуска, ссылка на дашборд.
       Черновик карточки не имеет — продолжается в мастере (как у запуска
       переоценки); возврат к списку — крошка-родитель каркаса -->
  <div class="launch-card" data-testid="cycle-launch-card">
    <Message v-if="failed" severity="error" :closable="false" data-testid="cycle-launch-error">
      Запуск #{{ launchId }} не загрузился
    </Message>
    <p v-else-if="!launch" class="muted small">Запуск загружается…</p>
    <template v-else>
      <div class="head-row">
        <h2 style="margin:0" data-testid="cycle-launch-title">
          {{ title }}
          <Tag :value="CYCLE_LAUNCH_STATUS_LABELS[launch.status] || launch.status"
               :severity="CYCLE_LAUNCH_STATUS_SEVERITY[launch.status] || 'secondary'"
               data-testid="cycle-launch-status" />
        </h2>
        <!-- дашборд ведёт циклы, созданные этим разделом; дашборд принимает цикл
             выбором в шапке (в адресе его нет) — ссылка на раздел -->
        <router-link to="/dashboard" class="ulink" data-testid="cycle-launch-dashboard">
          Открыть дашборд цикла →</router-link>
      </div>
      <p class="muted small" data-testid="cycle-launch-meta">
        Запустил: {{ launch.author?.name || 'не записан' }}
        · {{ launchWhen(launch.launched_at) }}
        · создан {{ launchWhen(launch.created_at) }}
        <!-- история запуска — окном переходов, карточку не уводит; ссылка — только
             с правом чтения аудита, иначе окно обещает журнал, которого нет -->
        <template v-if="auth.can('ROLE_R_AUDIT')"> · <EntityTransitionsLink
                       :to="{ entityType: 'cycle_launch', entityId: launch.id }"
                       testid="cycle-launch-transitions-link" /></template>
      </p>

      <!-- настройки цикла, применённые запуском -->
      <section class="block" data-testid="cycle-launch-settings">
        <h3>Настройки цикла</h3>
        <div class="settings-grid">
          <div><span class="label">Название</span><b>{{ cycleName }}</b></div>
          <div><span class="label">Период</span>{{ periodText }}</div>
          <div><span class="label">Предыдущий цикл</span>{{ prevCycleText }}</div>
        </div>
        <div class="deadlines">
          <div v-for="(d, s) in deadlines" :key="s" class="muted small">
            {{ CYCLE_STAGE_NAMES[s] || s }}: до {{ String(d).slice(0, 10) }}
          </div>
          <span v-if="!Object.keys(deadlines).length" class="muted small">дедлайны стадий не заданы</span>
        </div>
      </section>

      <!-- состав запуска — числа (design: summary); сужение состава живёт в цикле
           (участники = активные минус исключённые), здесь — итоги запуска -->
      <section class="block" data-testid="cycle-launch-composition">
        <h3>Состав</h3>
        <div class="settings-grid">
          <div><span class="label">В составе</span><b data-testid="cycle-launch-employees">{{ launch.summary?.employees ?? launch.employees }}</b></div>
          <div><span class="label">Вне состава (исключены запуском)</span>{{ launch.summary?.out_of_scope ?? 0 }}</div>
          <div><span class="label">Исключены вручную</span>{{ launch.summary?.excluded ?? 0 }}</div>
        </div>
      </section>

      <!-- результат проверки на момент запуска: сервер отклоняет запуск с
           блокирующими проблемами (409) — запущенный состав их не имел -->
      <Message severity="success" :closable="false" data-testid="cycle-launch-check">
        Проверка при запуске пройдена: блокирующих проблем — 0.
      </Message>
    </template>
  </div>
</template>

<script setup lang="ts">
import EntityTransitionsLink from './EntityTransitionsLink.vue'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { cycleLaunchApi, type CycleLaunchCard as Card } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { usePageLabel } from '../composables/usePageLabel'
import { CYCLE_LAUNCH_STATUS_LABELS, CYCLE_LAUNCH_STATUS_SEVERITY, launchTitle, launchWhen } from '../domain/cycleLaunch'
import { CYCLE_STAGE_NAMES } from '../domain/cycle'

const props = defineProps<{ launchId: number }>()

const router = useRouter()
// подпись страницы для крошек каркаса («Perf Review › Запуски циклов › <имя цикла>»);
// возврат к списку — родительская крошка каркаса, отдельной стрелки у карточки нет
const pageLabel = usePageLabel()
const auth = useAuth()

const launch = ref<Card | null>(null)
const failed = ref(false)

const title = computed(() => launch.value ? launchTitle(launch.value) : '')
const cycleName = computed(() => launch.value?.cycle?.name || launch.value?.params.settings.name || '—')
const deadlines = computed(() => (launch.value?.cycle?.stage_deadlines || {}) as Record<string, string>)
const periodText = computed(() => {
  const c = launch.value?.cycle
  if (!c) return '—'
  if (c.period_start && c.period_end) return `${c.period_start.slice(0, 10)} — ${c.period_end.slice(0, 10)}`
  if (c.period_start) return `с ${c.period_start.slice(0, 10)}`
  if (c.period_end) return `по ${c.period_end.slice(0, 10)}`
  return 'не задан'
})
const prevCycleText = computed(() => {
  const prev = launch.value?.params.settings.prev_cycle_id
  return prev ? `#${prev}` : 'нет'
})

async function load() {
  failed.value = false
  launch.value = null
  try {
    launch.value = await cycleLaunchApi.card(props.launchId)
    // крошка называет имя цикла, а без имени — номер черновика
    pageLabel.set(launchTitle(launch.value))
    // черновик не имеет карточки запуска — продолжается в мастере (cycle-launch)
    if (launch.value.status === 'draft') {
      await router.replace(`/admin/cycle-launch/new?draft=${launch.value.id}`)
    }
  } catch {
    failed.value = true
  }
}
watch(() => props.launchId, load, { immediate: true })
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; gap: 12px; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 0; }
.block { border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3); background: var(--t-surface); }
.block h3 { margin: 0 0 8px; font-size: 1rem; }
.settings-grid { display: flex; gap: 28px; flex-wrap: wrap; }
.settings-grid > div { display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; }
.label { font-size: 0.78rem; color: var(--t-text-subtle); }
.deadlines { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

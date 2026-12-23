<template>
  <!-- Раздел «Запуски циклов» (change cycle-launch): черновик и запуск — одна
       сущность, одна таблица. Создание — только мастером («Создать цикл»);
       у черновика — «Продолжить» и «Удалить», у запущенного — «Открыть»:
       действия неприменимые к состоянию не показываются -->
  <div class="head-row">
    <span class="muted small">Цикл создаётся мастером: состав → проверка → настройка → запуск.
      Черновик сохраняется сам — к нему можно вернуться.</span>
    <Button icon="pi pi-plus" label="Создать цикл" data-testid="btn-new-cycle-launch"
            @click="router.push('/admin/cycle-launch/new')" />
  </div>
  <AppTable :value="filtered" row-key="id" size="small" table-testid="cycle-launch-table"
            :loading="loading" :empty-text="emptyText" scrollable compact removable-sort
            attention="queue">
    <!-- состояние рабочего списка (Т12) — первым рядом быстрых фильтров -->
    <template #quick>
      <AttentionChips :model="state" :counts="counts" testid="cycle-launch-table"
                      aria-label="Состояние запусков циклов" @update:model="setAttention" />
    </template>
    <template #filters>
      <Select v-model="f.status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" size="small" show-clear class="f-field"
              data-testid="cycle-launch-status-filter" @update:model-value="onStatusChange" />
      <!-- «Автор» — списком пользователей; он читается по праву ROLE_R_USERS -->
      <Select v-if="auth.can('ROLE_R_USERS')" v-model="f.author" :options="authors"
              option-label="label" option-value="value" placeholder="Автор" size="small"
              show-clear filter class="f-field" data-testid="cycle-launch-author-filter" />
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="f.q" placeholder="Поиск по названию" size="small" class="w100"
                   data-testid="cycle-launch-q" />
      </span>
    </template>
    <Column header="Название" style="min-width: 220px" sortable sort-field="name" :sort-order="1">
      <template #body="{ data: r }">
        <b>{{ launchTitle(r) }}</b>
      </template>
    </Column>
    <Column header="Статус" style="width: 110px" sortable sort-field="status">
      <template #body="{ data: r }">
        <Tag :value="CYCLE_LAUNCH_STATUS_LABELS[r.status] || r.status"
             :severity="CYCLE_LAUNCH_STATUS_SEVERITY[r.status] || 'secondary'" class="wf-nowrap"
             :data-testid="`cycle-launch-status-${r.id}`" />
      </template>
    </Column>
    <Column header="Автор" style="min-width: 140px" sortable sort-field="author.name">
      <template #body="{ data: r }">{{ r.author?.name || '—' }}</template>
    </Column>
    <!-- дата по состоянию: у черновика — последняя правка («Изменён»),
         у запущенного/завершённого — дата запуска («Запущен») -->
    <Column header="Дата" style="width: 130px" sortable sort-field="date">
      <template #body="{ data: r }">
        <div :data-testid="`cycle-launch-date-${r.id}`">
          <span class="wf-nowrap">{{ when(r.date) }}</span>
          <div class="muted small wf-nowrap">{{ r.dateLabel }}</div>
        </div>
      </template>
    </Column>
    <Column header="Сотрудников" style="width: 120px" sortable sort-field="employees">
      <template #body="{ data: r }">
        <!-- Т5: число-ссылка на отфильтрованный список — вкладка «Состав» карточки
             (у черновика карточка ведёт в мастер, на ступень «Состав») -->
        <RouterLink :to="`/admin/cycle-launch/${r.id}?tab=composition`" class="ulink"
                    :data-testid="`cycle-launch-employees-${r.id}`">{{ r.employees }}</RouterLink>
      </template>
    </Column>
    <!-- действия значками с подсказкой, колонка закреплена справа (единый формат таблиц) -->
    <Column header="Действия" style="width: 110px" frozen align-frozen="right">
      <template #body="{ data: r }">
        <template v-if="r.status === 'draft'">
          <Button icon="pi pi-pencil" text rounded size="small" aria-label="Продолжить"
                  v-tooltip.top="'Продолжить черновик'" :data-testid="`cycle-launch-continue-${r.id}`"
                  @click="router.push(`/admin/cycle-launch/new?draft=${r.id}`)" />
          <Button icon="pi pi-trash" text rounded size="small" severity="danger" aria-label="Удалить"
                  v-tooltip.top="`Удалить черновик #${r.id}`"
                  :data-testid="`cycle-launch-delete-${r.id}`" @click="deleteDraft(r)" />
        </template>
        <Button v-else icon="pi pi-eye" text rounded size="small" aria-label="Открыть"
                v-tooltip.top="'Открыть карточку запуска'" :data-testid="`cycle-launch-open-${r.id}`"
                @click="router.push(`/admin/cycle-launch/${r.id}`)" />
      </template>
    </Column>
  </AppTable>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import AttentionChips from './AttentionChips.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { adminApi, cycleLaunchApi, type CycleLaunchRow } from '../api/endpoints'
import { type AttentionState } from '../domain/attention'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'
import { CYCLE_LAUNCH_STATUS_LABELS, CYCLE_LAUNCH_STATUS_SEVERITY, launchTitle, launchWhen as when } from '../domain/cycleLaunch'

const router = useRouter()
const auth = useAuth()
const toast = useToast()
const confirmDialog = useAppConfirm()

const STATUS_OPTIONS = Object.entries(CYCLE_LAUNCH_STATUS_LABELS)
  .map(([value, label]) => ({ value, label }))

const rows = ref<(CycleLaunchRow & { date: string | null; dateLabel: string })[]>([])
const loading = ref(false)
/** фильтры по выведенным колонкам; список приходит целиком (шапка 200 строк) —
 *  фильтр и поиск применяются на клиенте, как у «Пользователей и ролей»;
 *  состояние запрошено у сервера (D8) */
const f = ref<{ status: string | null; author: number | null; q: string }>({
  status: null, author: null, q: '',
})
const authors = ref<{ label: string; value: number }[]>([])

/** состояние рабочего списка (Т12): по умолчанию «Открытые» (черновики и запущенные).
 *  Статус из закрытых держит «Все», пока фильтр стоит, — снятие возвращает «Открытые» (D5) */
const CLOSED_STATUSES = ['closed', 'cancelled']
const attention = ref<AttentionState>('open')
const counts = ref<{ open: number; closed: number }>({ open: 0, closed: 0 })
const state = computed({
  get: () => (CLOSED_STATUSES.includes(f.value.status || '') ? 'all' as const : attention.value),
  set: (v: AttentionState) => { attention.value = v },
})
function setAttention(v: AttentionState) {
  if (attention.value === v) return
  attention.value = v
  void load()
}
/** выбор статуса: закрытый держит «Все» (D5), снятие и открытый возвращают «Открытые»;
 *  перезапрос — только при смене состояния, сам фильтр статусный клиентский */
function onStatusChange() {
  const before = state.value
  if (!CLOSED_STATUSES.includes(f.value.status || '')) attention.value = 'open'
  if (state.value !== before) void load()
}

const filtered = computed(() => rows.value.filter((r) => {
  if (f.value.status && r.status !== f.value.status) return false
  if (f.value.author && r.author?.id !== f.value.author) return false
  const q = f.value.q.trim().toLowerCase()
  return !q || launchTitle(r).toLowerCase().includes(q)
}))

const emptyText = computed(() =>
  state.value === 'open' && !loading.value && !rows.value.length
    ? 'Открытых нет — закрытые запуски под плашкой «Закрытые»'
    : `Запусков циклов с такими фильтрами нет`)

async function load() {
  loading.value = true
  try {
    const res = await cycleLaunchApi.list(state.value)
    counts.value = res.counts
    // дата колонки «Дата» — по состоянию: черновик менялся, запуск состоялся
    rows.value = res.items.map((r) => ({
      ...r,
      date: r.status === 'draft' ? r.updated_at : r.launched_at,
      dateLabel: r.status === 'draft' ? 'Изменён' : 'Запущен',
    }))
  } catch { /* raise уже показал ошибку */ } finally {
    loading.value = false
  }
}

/** «Удалить черновик»: состава запуска у черновика нет — удаляются только
 *  настройки состава; подтверждение называет черновик и необратимость */
async function deleteDraft(r: CycleLaunchRow) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик #${r.id}?`,
    message: `Что: черновик запуска цикла «${launchTitle(r)}» — сотрудников в составе: ${r.employees}`
      + '\nЦикла у черновика ещё нет — удаляются только настройки состава.'
      + '\nНастройки нельзя будет восстановить.',
    okLabel: 'Удалить черновик', danger: true,
  })
  if (ok === null) return
  try {
    await cycleLaunchApi.deleteDraft(r.id)
    toast.add({ severity: 'success', summary: `Черновик #${r.id} удалён`, life: 4000 })
  } catch { /* raise уже показал ошибку */ } finally {
    await load()
  }
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// или мастера и возврат на вкладку перечитывают данные, фильтры — на месте
const route = useRoute()
watch(() => route.path, (path) => {
  if (path === '/admin/cycle-launch') void load()
})

onMounted(() => {
  void load()
  // авторы запусков — пользователи с учёткой (id null — ещё не входили)
  if (auth.can('ROLE_R_USERS')) {
    adminApi.users()
      .then((users) => {
        authors.value = users
          .filter((u) => u.id !== null)
          .map((u) => ({ label: u.full_name || u.email, value: u.id as number }))
          .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
      })
      .catch(() => { /* без справочника фильтр автора недоступен, список работает */ })
  }
})
</script>

<style scoped>
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; flex-wrap: wrap; }
.wf-nowrap { white-space: nowrap; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

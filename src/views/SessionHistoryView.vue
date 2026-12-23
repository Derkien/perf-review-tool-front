<template>
  <!-- История сессии ассесмента (приказ 22.12, order:21): агрегирующая страница всех
       действий сессии — переходы статусов и сторон, отметки, комментарии этапов,
       ответственные, дедлайн — с типом, актором и переходом к сущности. Маршрут
       верхнего уровня (не /admin/…), доступ — право управления матрицами.
       Паттерн (К8) — референс SelfReviewsView: фильтры в блоке таблицы (Т2/Т3),
       действия значком в колонке «Действия» (Т4), возврат крошкой (Н1/Н2). -->
  <div class="page">
    <div class="head">
      <h1 style="margin:0">История сессии #{{ sessionId }}</h1>
      <!-- возврат одним кликом (Н2/Н4): «← Карточка сессии» — та сессия, историю которой
           смотрим. Имя сотрудника ссылкой среди «запуск #N» и «все сессии →» выходом не
           читалось (заказчик 23.12: «из верхней карточки я же не смог вернуться в ту
           сессию, историю которой я смотрю… к карточке самой тоже нужно дать возможность
           перейти»). Родительская крошка — реестр сессий (тем, кто его открывает) -->
      <p v-if="header" class="exits">
        <router-link :to="cardLink" class="ulink exit" data-testid="session-history-card">← Карточка сессии</router-link>
        <router-link v-if="canOpenRegistry" to="/admin/assessment-sessions" class="ulink"
                     data-testid="session-history-registry">· все сессии →</router-link>
      </p>
      <p class="muted lead">
        Все действия сессии в одном месте: переходы статусов и сторон, кто какую оценку
        проставил и менял, комментарии этапов, замены ответственных, продления дедлайна.
      </p>
      <p v-if="header" class="muted lead" data-testid="session-history-subject">
        Сотрудник: {{ header.employee_name }}
        · цель «{{ goalLabel(header.goal) }}» · дедлайн {{ header.deadline }}
        <router-link v-if="header.launch_id" :to="`/admin/reassessment/${header.launch_id}`"
                     class="ulink" data-testid="session-history-launch">
          · запуск #{{ header.launch_id }}</router-link>
      </p>
    </div>

    <AppTable attention-exempt="журнал: история событий одной сессии — записи читают, по ним не работают"
              :value="filtered" size="small" striped-rows scrollable :loading="loading"
              data-testid="session-history-table" table-testid="session-history"
              empty-text="Событий нет — сессия ещё не начинала жить"
              removable-sort :sort-field="sortField" :sort-order="sortOrder" @sort="onSort">
      <template #filters>
        <!-- тип события — перечислимое, выбор значений (Т2) -->
        <MultiSelect v-model="fTypes" :options="typeOptions" option-label="label"
                     option-value="value" placeholder="Тип" size="small" show-clear
                     class="f-field" data-testid="session-history-type" />
        <!-- кто делал — перечислимое: участники ленты + система (Т2) -->
        <MultiSelect v-model="fActors" :options="actorOptions" option-label="label"
                     option-value="value" placeholder="Кто" size="small" show-clear
                     class="f-field" data-testid="session-history-actor" />
        <!-- событие — текст, поиск (Т2) -->
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по событию" size="small" class="w100"
                     data-testid="session-history-q" />
        </span>
        <!-- «Обновить» — в блоке фильтров рядом с фильтрами (Т3) -->
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Перезагрузить ленту'"
                data-testid="session-history-refresh" @click="load" />
      </template>

      <Column field="at" header="Когда" sortable style="width: 170px">
        <template #body="{ data: e }">
          <span class="wf-nowrap">{{ new Date(e.at).toLocaleString('ru') }}</span>
        </template>
      </Column>
      <Column field="type_label" header="Тип" sortable sort-field="type" style="width: 150px">
        <template #body="{ data: e }">
          <Tag :value="e.type_label" severity="secondary" :data-testid="`history-type-${e.type}`" />
        </template>
      </Column>
      <Column field="actor_name" header="Кто" sortable style="width: 190px">
        <template #body="{ data: e }">{{ e.actor_name }}</template>
      </Column>
      <Column field="summary" header="Событие" style="min-width: 320px">
        <template #body="{ data: e }">
          <span class="summary">{{ e.summary }}</span>
        </template>
      </Column>
      <!-- переход к сущности (Н5): событие живёт в карточке сотрудника, на месте
           сессии; значок в «Действиях» — как в реестре сессий (Т4) -->
      <Column header="Действия" style="width: 110px" frozen align-frozen="right">
        <template #body="{ data: e }">
          <i class="pi pi-user act" aria-label="Открыть карточку"
             :data-testid="`history-open-${e.type}`"
             v-tooltip.top="`Карточка ${header?.employee_name} на месте сессии`"
             @click="router.push(cardLink)" />
        </template>
      </Column>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Tag from 'primevue/tag'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { competenciesApi, type SessionHistoryEvent, type SessionHistory } from '../api/endpoints'
import { usePageLabel } from '../composables/usePageLabel'
import { useSessionGoals } from '../composables/useSessionGoals'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
// последняя крошка называет страницу: «Perf Review › Ассесмент-сессии › История сессии #N»
const pageLabel = usePageLabel()
const { goalLabel, ensure: loadGoals } = useSessionGoals()
void loadGoals()

const sessionId = computed(() => Number(route.params.id))
const header = ref<SessionHistory['session'] | null>(null)
const events = ref<(SessionHistoryEvent & { type_label: string; actor_name: string })[]>([])
const loading = ref(false)

/** право раздела «Ассесмент-сессии» (вход в реестр) — родительская крошка-ссылка */
const canOpenRegistry = computed(() => auth.can('ROLE_U_COMPETENCY_REASSESSMENT'))
const cardLink = computed(() =>
  `/staff/${header.value?.employee_id}?session=${sessionId.value}`)

const TYPE_LABELS: Record<string, string> = {
  session: 'Сессия', side: 'Сторона', mark: 'Отметка', comment: 'Комментарий',
  responsible: 'Ответственные', deadline: 'Дедлайн', review: 'Разбор',
  approver: 'Утверждающий',
}

async function load() {
  loading.value = true
  try {
    const body = await competenciesApi.assessmentSessionHistory(sessionId.value)
    header.value = body.session
    pageLabel.set(`История сессии #${body.session.id}`)
    events.value = body.events.map((e) => ({
      ...e, type_label: TYPE_LABELS[e.type] || e.type,
      actor_name: e.actor?.name || 'система',
    }))
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(sessionId, (id, old) => { if (id && id !== old) load() })

// --- фильтры в блоке таблицы (Т2/Т3): перечислимое — выбор, текст — поиск ---
const fTypes = ref<string[] | null>(null)
const fActors = ref<string[] | null>(null)
const q = ref('')

const typeOptions = computed(() =>
  [...new Set(events.value.map((e) => e.type))].map((t) => ({
    value: t, label: TYPE_LABELS[t] || t })))
const actorOptions = computed(() => {
  const names = [...new Set(events.value.map((e) => e.actor_name))]
  return names.map((n) => ({ value: n, label: n }))
})

const filtered = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return events.value.filter((e) =>
    (!fTypes.value || !fTypes.value.length || fTypes.value.includes(e.type))
    && (!fActors.value || !fActors.value.length || fActors.value.includes(e.actor_name))
    && (!needle || e.summary.toLowerCase().includes(needle)))
})

// сортировка — одна колонка, как в реестрах (по умолчанию хронология событий)
const sortField = ref('at')
const sortOrder = ref<1 | -1>(1)
function onSort(e: { sortField: string; sortOrder: 1 | -1 }) {
  sortField.value = e.sortField
  sortOrder.value = e.sortOrder
}
</script>

<style scoped>
.head { margin-bottom: 12px; }
.exits { margin: 4px 0 8px; }
.exit { font-weight: 600; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.summary { overflow-wrap: anywhere; }
.wf-nowrap { white-space: nowrap; }
.act { cursor: pointer; color: var(--t-primary); }
</style>

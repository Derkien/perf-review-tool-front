<template>
  <!-- Раздел «Стейт-машины» (openspec entity-state-transitions-journal, D7–D9):
       обзор — перечень типов + журнал; страница типа — матрица из каталога
       (+ у цикла прежняя схема стадий) и журнал типа. Панели админки живут в DOM
       одновременно: контент — только пока раздел активен, каталог грузится один раз -->
  <div v-if="active">
    <!-- шапки: страница типа — крошка над заголовком (как «Запуски › Черновик #N» в мастере) -->
    <template v-if="machine">
      <nav class="sm-crumbs" aria-label="Хлебные крошки">
        <router-link to="/admin/state-machines" class="ulink" data-testid="sm-back">Стейт-машины</router-link>
        <span class="sm-crumb-sep">›</span>
      </nav>
      <h1>{{ machine.title }}</h1>
      <p class="muted sm-desc">{{ machine.description }}</p>
    </template>
    <template v-else-if="loaded">
      <h1>Стейт-машины</h1>
      <p class="muted sm-desc">
        Как статусы сущностей меняются в системе: у каждой машины — свои места
        и переходы. История смен — в журнале ниже.
      </p>
      <!-- машины — пилюли в одну-две строки: журнал («самое главное», заказчик 17.12)
           остаётся в первой трети экрана; счётчики и пояснение машины — на её странице -->
      <div class="sm-types">
        <router-link v-for="t in types" :key="t.type" :to="`/admin/state-machines/${t.type}`"
                     class="sm-type" :data-testid="`sm-type-${t.type}`"
                     :title="`${t.places.length} состояний · ${t.transitions.length} переходов`">
          {{ t.title }}
        </router-link>
      </div>
    </template>
    <Message v-else-if="catalogFailed" severity="error" :closable="false" data-testid="sm-catalog-error">
      Каталог стейт-машин не загрузился — обновите страницу
    </Message>
    <p v-else class="muted small">Каталог стейт-машин загружается…</p>

    <!-- журнал — за правом чтения аудита; без права ни таблицы, ни запроса.
         На обзоре и по ссылке «Переходы» (история одной сущности) — сразу под
         заголовком: читатель пришёл за журналом, а не за схемой -->
    <TransitionsJournal v-if="canAudit && (entityId || !machine)" :types="types"
                        :entity-type="machine?.type" :entity-id="entityId"
                        @clear-entity="clearEntity" />

    <!-- схема страницы типа: у цикла над матрицей — знакомая схема стадий с info-попапами (D8) -->
    <template v-if="machine">
      <template v-if="machine.type === 'review_cycle'">
        <p class="muted sm-desc">
          Стадии и переходы стейт-машины. Значок <b>i</b> у стадии — что на ней
          происходит и условия перехода дальше; гейты включаются в «Настройках цикла».
        </p>
        <WorkflowSchema />
      </template>
      <StateMachineMatrix :machine="machine" style="margin-top: 10px" />
    </template>
    <!-- журнал страницы типа без сущности — под схемой -->
    <TransitionsJournal v-if="canAudit && machine && !entityId" :types="types"
                        :entity-type="machine.type" @clear-entity="clearEntity" />
  </div>
</template>

<script setup lang="ts">
import Message from 'primevue/message'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import StateMachineMatrix from './StateMachineMatrix.vue'
import TransitionsJournal from './TransitionsJournal.vue'
import WorkflowSchema from './WorkflowSchema.vue'
import { statesApi, type StateMachine } from '../api/endpoints'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const canAudit = computed(() => auth.can('ROLE_R_AUDIT'))

// раздел активен, пока он в адресе: панель смонтирована всегда, запросы — только активной
const active = computed(() => route.params?.section === 'state-machines')

// --- каталог стейт-машин: один запрос на вход в раздел (внутри раздела не перечитывается) ---
const types = ref<StateMachine[]>([])
const loaded = ref(false)
const catalogFailed = ref(false)
async function loadCatalog() {
  if (loaded.value) return
  catalogFailed.value = false
  try {
    types.value = (await statesApi.catalog()).types
    loaded.value = true
  } catch { catalogFailed.value = true }
}
watch(active, (a) => { if (a) void loadCatalog() }, { immediate: true })

/** страница типа — id в адресе совпал с типом каталога (чужой id — обзор) */
const machine = computed(() =>
  types.value.find((t) => t.type === String(route.params?.id || '')))

/** сущность из ссылки «Переходы» (?entity_id=N) — журнал сужен до неё */
const entityId = computed(() => {
  const v = String(route.query?.entity_id || '')
  return /^\d+$/.test(v) ? Number(v) : null
})
// снятие чипа «Сущность #N» — параметр уходит из адреса (адрес остаётся честным)
function clearEntity() {
  void router.replace({ query: { ...route.query, entity_id: undefined } })
}
</script>

<style scoped>
/* крошка страницы типа — приглушённая строка над заголовком (мастер запуска — референс) */
.sm-crumbs { display: flex; gap: 8px; align-items: baseline; margin-bottom: 6px; font-size: .85rem;
  color: #64748b; }
.sm-crumb-sep { color: #94a3b8; }
.sm-desc { font-size: .85rem; margin: 0 0 10px; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
/* пилюли типов — компактный указатель: журнал не уезжает за пределы первого экрана */
.sm-types { display: flex; flex-wrap: wrap; gap: 6px 8px; margin-bottom: 14px; }
.sm-type { padding: 3px 12px; border: 1px solid #e2e8f0; border-radius: 999px; text-decoration: none;
  background: #fff; font-size: .82rem; color: #1e293b; }
.sm-type:hover { border-color: #94a3b8; background: #f8fafc; }
</style>

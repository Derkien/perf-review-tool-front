<template>
  <!-- Раздел «Схемы переходов» (openspec entity-state-transitions-journal, D7–D9, D19, D21):
       обзор — перечень машин из каталога; страница машины — график по умолчанию (у цикла —
       прежняя схема стадий с состоянием гейтов), переключателем — матрица из каталога.
       Журнала переходов здесь нет: журнал — свой раздел (заказчик 17.12: «если хочу
       посмотреть схему — иду и смотрю схему, если хочу посмотреть переходы — иду и смотрю
       переходы»). Панели админки живут в DOM одновременно: контент — только пока раздел
       активен, каталог грузится один раз, выбор «график / таблица» помнится в разделе -->
  <div v-if="active">
    <!-- шапки: страница машины — крошка над заголовком (как «Запуски › Черновик #N» в мастере) -->
    <template v-if="machine">
      <nav class="sm-crumbs" aria-label="Хлебные крошки">
        <router-link to="/admin/state-machines" class="ulink" data-testid="sm-back">Схемы переходов</router-link>
        <span class="sm-crumb-sep">›</span>
      </nav>
      <h1>{{ machine.title }}</h1>
      <p class="muted sm-desc">{{ machine.description }}</p>

      <SelectButton v-model="view" :options="VIEWS" option-label="label" option-value="value"
                    :allow-empty="false" size="small" aria-label="Вид схемы" class="sm-view"
                    data-testid="sm-view" />

      <template v-if="view === 'graph'">
        <p v-if="machine.type === 'review_cycle'" class="muted sm-desc">
          Стадии и переходы стейт-машины. Значок <b>i</b> у стадии — что на ней
          происходит и условия перехода дальше; гейты включаются в «Настройках цикла».
        </p>
        <p v-else class="muted sm-desc">
          Состояния и переходы стейт-машины. Значок <b>i</b> у состояния — что на нём
          происходит, у линии — кто и при каких условиях переходит. Линии над рядом —
          вперёд, под рядом — возвраты.
        </p>
        <WorkflowSchema v-if="machine.type === 'review_cycle'" />
        <StateMachineDiagram v-else :machine="machine" />
      </template>
      <StateMachineMatrix v-else :machine="machine" />
    </template>
    <template v-else-if="loaded">
      <h1>Схемы переходов</h1>
      <p class="muted sm-desc">
        Как статусы сущностей меняются в системе: у каждой машины — свои состояния
        и переходы. Кто и когда их менял — в разделе «Журнал переходов».
      </p>
      <!-- машины — пилюли в одну-две строки: тринадцать пунктов в меню колонка не вмещает -->
      <div class="sm-types">
        <router-link v-for="t in types" :key="t.type" :to="`/admin/state-machines/${t.type}`"
                     class="sm-type" :data-testid="`sm-type-${t.type}`"
                     :title="`${t.places.length} состояний · ${t.transitions.length} переходов`">
          {{ t.title }}
        </router-link>
      </div>
    </template>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="sm-catalog-error">
      Каталог стейт-машин не загрузился — обновите страницу
    </Message>
    <p v-else class="muted small">Каталог стейт-машин загружается…</p>
  </div>
</template>

<script setup lang="ts">
import Message from 'primevue/message'
import SelectButton from 'primevue/selectbutton'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import StateMachineDiagram from './StateMachineDiagram.vue'
import StateMachineMatrix from './StateMachineMatrix.vue'
import WorkflowSchema from './WorkflowSchema.vue'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'

const route = useRoute()

// раздел активен, пока он в адресе: панель смонтирована всегда, запросы — только активной
const active = computed(() => route.params?.section === 'state-machines')

// каталог — общий с журналом и окном переходов (один запрос на визит)
const { types, loaded, failed, ensure } = useMachinesCatalog()
watch(active, (a) => { if (a) void ensure() }, { immediate: true })

/** страница машины — id в адресе совпал с типом каталога (чужой id — обзор) */
const machine = computed(() =>
  types.value.find((t) => t.type === String(route.params?.id || '')))

// вид страницы машины: график по умолчанию («так легче воспринимать», заказчик 17.12);
// ref живёт, пока смонтирован раздел, — выбор переходит с машины на машину
const VIEWS: { label: string; value: 'graph' | 'table' }[] = [
  { label: 'График', value: 'graph' }, { label: 'Таблица', value: 'table' }]
const view = ref<'graph' | 'table'>('graph')
</script>

<style scoped>
/* крошка страницы машины — приглушённая строка над заголовком (мастер запуска — референс) */
.sm-crumbs { display: flex; gap: 8px; align-items: baseline; margin-bottom: 6px; font-size: .85rem;
  color: #64748b; }
.sm-crumb-sep { color: #94a3b8; }
.sm-desc { font-size: .85rem; margin: 0 0 10px; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.sm-view { margin-bottom: 10px; }
/* пилюли машин — компактный указатель обзора */
.sm-types { display: flex; flex-wrap: wrap; gap: 6px 8px; margin-bottom: 14px; }
.sm-type { padding: 3px 12px; border: 1px solid #e2e8f0; border-radius: 999px; text-decoration: none;
  background: #fff; font-size: .82rem; color: #1e293b; }
.sm-type:hover { border-color: #94a3b8; background: #f8fafc; }
</style>

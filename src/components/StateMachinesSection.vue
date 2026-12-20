<template>
  <!-- Раздел «Схемы переходов» (openspec entity-state-transitions-journal, D7–D9, D19, D23,
       D26–D28): одна страница — переключатель машин над схемой (машина сменяется на месте,
       адрес — replace), машина — график по умолчанию, переключателем — матрица из каталога;
       график и матрица — одни на все машины, включая цикл ревью. Журнала здесь нет: журнал —
       свой раздел (заказчик 17.12: «если хочу посмотреть схему — иду и смотрю схему, если
       хочу посмотреть переходы — иду и смотрю переходы»). Панели админки живут в DOM
       одновременно: контент — только пока раздел активен, каталог грузится один раз, выбор
       «график / таблица» помнится в разделе. Схема цикла — только управляющим циклами (D26) -->
  <div v-if="active" class="sm-section">
    <template v-if="loaded">
      <p class="muted sm-desc">
        Как статусы сущностей меняются в системе: у каждой машины — свои состояния
        и переходы. Кто и когда их менял — в разделе «Журнал переходов».
      </p>
      <!-- переключатель машин — пилюли в одну-две строки, прибит к верху прокрутки (как шапка
           таблицы): тринадцать пунктов в меню колонка не вмещает, машина сменяется на месте -->
      <div class="sm-types" role="tablist" aria-label="Стейт-машины">
        <button v-for="t in shown" :key="t.type" type="button" role="tab" class="sm-type"
                :class="{ 'is-active': t.type === machine?.type }"
                :aria-selected="t.type === machine?.type" :data-testid="`sm-type-${t.type}`"
                :title="`${t.places.length} состояний · ${t.transitions.length} переходов`"
                @click="pick(t.type)">
          {{ t.title }}
        </button>
      </div>

      <template v-if="machine">
        <h2 class="sm-title">{{ machine.title }}</h2>
        <p class="muted sm-desc">{{ machine.description }}</p>

        <SelectButton v-model="view" :options="VIEWS" option-label="label" option-value="value"
                      :allow-empty="false" size="small" aria-label="Вид схемы" class="sm-view"
                      data-testid="sm-view" />

        <template v-if="view === 'graph'">
          <p class="muted sm-desc">
            Состояния и переходы стейт-машины. Значок <b>i</b> у состояния — что на нём
            происходит, у линии — кто и при каких условиях переходит. Сплошная линия —
            переход вперёд, пунктирная — возврат; точка — начало линии, стрелка — её конец.
          </p>
          <!-- легенда значков на линии: те же значки, что на схеме, с подписью словами
               (заказчик 18.12: «значок замка не понятный, в легенде нет подписи») -->
          <div v-if="hasBadges" class="muted sm-legend" data-testid="sm-legend">
            <span>Значки на линии:</span>
            <span class="sm-legend-item" data-testid="sm-legend-gate-on"><StateBadge kind="gate" :on="true" :size="18" /> Гейт включён — переход заблокирован, пока условие не выполнено</span>
            <span class="sm-legend-item" data-testid="sm-legend-gate-off"><StateBadge kind="gate" :on="false" :size="18" /> Гейт выключен — условие не проверяется</span>
            <span class="sm-legend-item" data-testid="sm-legend-assignments"><StateBadge kind="assignments" :size="18" /> Переход создаёт задания</span>
          </div>
          <StateMachineDiagram :machine="machine" />
        </template>
        <StateMachineMatrix v-else :machine="machine" />
      </template>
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
import { useRoute, useRouter } from 'vue-router'
import StateBadge from './StateBadge.vue'
import StateMachineDiagram from './StateMachineDiagram.vue'
import StateMachineMatrix from './StateMachineMatrix.vue'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()

// раздел активен, пока он в адресе: панель смонтирована всегда, запросы — только активной
const active = computed(() => route.params?.section === 'state-machines')

// каталог — общий с журналом и окном переходов (один запрос на визит)
const { types, loaded, failed, ensure } = useMachinesCatalog()
watch(active, (a) => { if (a) void ensure() }, { immediate: true })

// схема цикла — только тем, кто вправе создавать циклы или переключать их стадии (D26)
const shown = computed(() => types.value
  .filter((t) => t.type !== 'review_cycle' || auth.canAny('ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE')))

/** машина страницы: та, что в адресе (из доступных); чужой или отсутствующий id — первая доступная */
const machine = computed(() =>
  shown.value.find((t) => t.type === String(route.params?.id || '')) ?? shown.value[0])

// страница машины зовёт себя для крошки («Perf Review › Схемы переходов › <машина>»);
// подпись хранится с адресом, для которого названа
const pageLabel = usePageLabel()
watch(machine, (m) => { if (m) pageLabel.set(m.title) }, { immediate: true })

// подсказка о значках — только у машин, где есть переходы за гейтом или с заданиями
const hasBadges = computed(() =>
  machine.value?.transitions.some((t) => t.gate || t.assignments) ?? false)

/** машина сменяется на месте; адрес — replace: «назад» браузера возвращает туда, откуда
 *  пришли в раздел, а не листает машины */
function pick(type: string) {
  if (type !== machine.value?.type) void router.replace({ path: `/admin/state-machines/${type}` })
}

// вид схемы: график по умолчанию («так легче воспринимать», заказчик 17.12);
// ref живёт, пока смонтирован раздел, — выбор переходит с машины на машину
const VIEWS: { label: string; value: 'graph' | 'table' }[] = [
  { label: 'График', value: 'graph' }, { label: 'Таблица', value: 'table' }]
const view = ref<'graph' | 'table'>('graph')
</script>

<style scoped>
.sm-desc { font-size: .85rem; margin: 0 0 10px; }
.sm-title { margin: 4px 0 6px; font-size: 1.3rem; }
.sm-view { margin-bottom: 10px; }
/* легенда значков: значок и подпись — парой, пары переносятся */
.sm-legend { display: flex; flex-wrap: wrap; gap: 4px 20px; font-size: .85rem; margin: 0 0 10px; }
.sm-legend-item { display: inline-flex; align-items: center; gap: 6px; }
/* переключатель машин — прибит к верху прокрутки; фон закрывает то, что прокручивается под ним */
.sm-types { position: sticky; top: 0; z-index: 6; display: flex; flex-wrap: wrap; gap: 6px 8px;
  margin-bottom: 14px; padding: 8px 0; background: var(--t-surface); }
.sm-type { padding: 3px 12px; border: 1px solid var(--t-border); border-radius: 999px; background: var(--t-surface);
  font: inherit; font-size: .82rem; color: var(--t-text-2); cursor: pointer; }
.sm-type:hover { border-color: var(--t-border-strong); background: var(--t-surface-alt-2); }
.sm-type.is-active { border-color: var(--t-primary); background: var(--t-primary-solid); color: var(--t-on-color); }
</style>

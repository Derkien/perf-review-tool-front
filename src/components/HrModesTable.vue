<template>
  <!-- Режимы мест внешних кадровых событий (change external-hr-events): место → что
       делает процедура → режим. Переключаются только места, где бывает неоднозначность,
       и только с правом настроек; режим — выбор из двух названных вариантов (заказчик
       20.12: тумблер «включён/выключен» читался неверно), смена — подтверждением,
       пишется в аудит настроек. Таблица живёт в настройках системы; панель — единый
       вид журналов (02-TABLES §«Журналы») -->
  <section class="journal" data-testid="hr-modes">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Кадровые события: режимы мест</h2>
        <p class="muted small journal-note">
          «Автоматика» — кадровый пакет выполняет последствие сам. «На утверждении» —
          последствие не выполняется и ждёт решения в разделе «Решения по событиям».
        </p>
      </div>
    </div>
    <p v-if="failed" class="state state-error" data-testid="hr-modes-error">
      Режимы не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
    </p>
    <!-- фильтры в блоке таблицы (Т2): Место — поиск, Режим — выбором;
         «Что делает процедура» — описание процедуры, фильтра по матрице не имеет -->
    <AppTable v-else attention-exempt="справочник: режимы процедуры по местам — настройки, у строки нет «закрыто»"
              :value="filteredPlaces" size="small" row-key="code" :loading="loading"
              table-testid="hr-modes-table" empty-text="Мест нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск по месту" size="small" class="w100"
                     data-testid="hr-modes-q" />
        </span>
        <Select v-model="fMode" :options="MODE_OPTIONS" option-label="label" option-value="value"
                placeholder="Режим" size="small" show-clear class="f-field"
                data-testid="hr-modes-mode-filter" />
      </template>
      <Column field="title" header="Место" sortable style="min-width: 210px" />
      <Column field="does" header="Что делает процедура" style="min-width: 440px" />
      <Column field="mode" header="Режим" sortable style="width: 270px" frozen align-frozen="right">
        <template #body="{ data: p }">
          <SelectButton v-if="p.switchable && canEdit" :key="`${p.code}:${askTick}`"
                        :model-value="p.mode" :options="MODE_OPTIONS" option-label="label" option-value="value"
                        :allow-empty="false" size="small" :disabled="busy"
                        :aria-label="`Место «${p.title}»: ${MODE_LABELS[p.mode] ?? p.mode}`"
                        :data-testid="`hr-mode-${p.code}`"
                        @update:model-value="(m: string) => switchMode(p, m === 'manual' ? 'manual' : 'auto')" />
          <Tag v-else :value="MODE_LABELS[p.mode] ?? p.mode" :severity="p.mode === 'manual' ? 'warn' : 'success'"
               v-tooltip.top="p.switchable ? undefined : 'Не переключается: правило однозначное'"
               :data-testid="`hr-mode-${p.code}`" />
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppTable from './AppTable.vue'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { adminApi, hrEventsApi, type HrPlace } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useAuth } from '../stores/auth'

const auth = useAuth()
const confirmDialog = useAppConfirm()
const toast = useToast()

const places = ref<HrPlace[]>([])
const loading = ref(false)
const failed = ref(false)
const busy = ref(false)

// --- фильтры таблицы (Т2, клиентские): поиск по месту, режим — выбором ---
const fQ = ref('')
const fMode = ref<string | null>(null)
const filteredPlaces = computed(() => {
  const s = fQ.value.trim().toLowerCase()
  return places.value.filter((p) =>
    (!fMode.value || p.mode === fMode.value)
    && (!s || p.title.toLowerCase().includes(s)))
})
/** смена режима — право настроек (то же, что у общих настроек) */
const canEdit = auth.can('ROLE_U_SETTINGS')
/** пересборка выбора после клика: вариант отмечен по состоянию каталога, а не по клику
 *  до подтверждения */
const askTick = ref(0)

type HrMode = 'auto' | 'manual'
const MODE_LABELS: Record<string, string> = { auto: 'Автоматика', manual: 'На утверждении' }
const MODE_OPTIONS = (Object.keys(MODE_LABELS) as HrMode[])
  .map((value) => ({ value, label: MODE_LABELS[value]! }))

async function load() {
  loading.value = true
  failed.value = false
  try {
    places.value = await hrEventsApi.places()
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  } finally {
    loading.value = false
  }
}

async function switchMode(p: HrPlace, mode: HrMode) {
  if (mode === p.mode) return
  askTick.value++
  const toManual = mode === 'manual'
  const ok = await confirmDialog.ask({
    header: toManual ? '«На утверждении»?' : '«Автоматика»?',
    message: toManual
      ? `Место: ${p.title}\n\nПакет перестанет выполнять это последствие сам: оно будет `
        + 'ждать решения в разделе «Решения по событиям».'
      : `Место: ${p.title}\n\nПакет будет выполнять это последствие сам, без решения.`,
    okLabel: toManual ? 'Оставить на утверждении' : 'Включить автоматику',
    danger: toManual,
  })
  // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  // настройка хранит режимы всех переключаемых мест — правка уходит целиком
  const modes = Object.fromEntries(places.value.filter((x) => x.switchable)
    .map((x) => [x.code, x.code === p.code ? mode : x.mode]))
  busy.value = true
  try {
    await adminApi.putSettings({ hr_event_modes: modes })
    await load()
    toast.add({ severity: 'success', life: 4000,
      summary: toManual ? 'Место оставлено на утверждении' : 'Автоматика включена',
      detail: p.title })
  } catch { /* raise уже показал */ } finally { busy.value = false }
}

onMounted(load)
</script>

<style scoped>
.state { margin: 8px 0; }
.state-error { color: var(--t-danger-strong); }
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit;
  color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
</style>

<template>
  <!-- Режимы мест внешних кадровых событий (change external-hr-events): место → что
       делает процедура → режим. Переключаются только места, где бывает неоднозначность,
       и только с правом настроек; смена — подтверждением, пишется в аудит настроек.
       Панель — единый вид журналов (02-TABLES §«Журналы»): шапка, затем таблица -->
  <section class="journal" data-testid="hr-modes">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Режимы мест</h2>
        <p class="muted small journal-note">
          Автоматика — кадровый пакет выполняет последствие сам. Ручной привод —
          последствие не выполняется и ждёт вашего решения в «Входящих изменениях».
        </p>
      </div>
    </div>
    <p v-if="failed" class="state state-error" data-testid="hr-modes-error">
      Режимы не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
    </p>
    <AppTable v-else :value="places" size="small" row-key="code" :loading="loading"
              table-testid="hr-modes-table" empty-text="Мест нет">
      <Column field="title" header="Место" sortable style="min-width: 210px" />
      <Column field="does" header="Что делает процедура" style="min-width: 440px" />
      <Column field="mode" header="Режим" sortable style="width: 230px">
        <template #body="{ data: p }">
          <!-- PrimeVue переключает собственное состояние в момент клика — до подтверждения;
               пересборка по askTick сразу возвращает переключателю истинное состояние -->
          <ToggleSwitch v-if="p.switchable && canEdit" :key="`${p.code}:${askTick}`"
                        :model-value="p.mode === 'manual'" :disabled="busy"
                        :aria-label="`Место «${p.title}»: ${MODE_LABELS[p.mode]}`"
                        :data-testid="`hr-mode-${p.code}`"
                        @update:model-value="(v: boolean) => switchMode(p, v ? 'manual' : 'auto')" />
          <Tag v-else-if="!p.switchable" value="автоматика" severity="secondary"
               v-tooltip.top="'Не переключается'" :data-testid="`hr-mode-${p.code}`" />
          <Tag v-else :value="MODE_LABELS[p.mode]" :severity="p.mode === 'manual' ? 'warn' : 'success'"
               :data-testid="`hr-mode-${p.code}`" />
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AppTable from './AppTable.vue'
import Column from 'primevue/column'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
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
/** смена режима — право настроек (то же, что у общих настроек) */
const canEdit = auth.can('ROLE_U_SETTINGS')
/** метка пересборки переключателей: PrimeVue ToggleSwitch меняет собственное состояние
 *  до подтверждения — после клика компонент собирается заново с состоянием каталога */
const askTick = ref(0)

const MODE_LABELS: Record<string, string> = { auto: 'автоматика', manual: 'ручной привод' }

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

async function switchMode(p: HrPlace, mode: 'auto' | 'manual') {
  askTick.value++
  const toManual = mode === 'manual'
  const ok = await confirmDialog.ask({
    header: toManual ? 'Включить ручной привод?' : 'Вернуть автоматику?',
    message: toManual
      ? `Место: ${p.title}\n\nПакет перестанет выполнять это последствие сам: оно будет `
        + 'ждать вашего решения в «Входящих изменениях».'
      : `Место: ${p.title}\n\nПакет снова будет выполнять это последствие сам.`,
    okLabel: toManual ? 'Включить ручной привод' : 'Вернуть автоматику',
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
    toast.add({ severity: 'success', life: 4000, summary: toManual ? 'Ручной привод включён' : 'Автоматика включена',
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

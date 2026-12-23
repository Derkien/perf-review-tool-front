<template>
  <Dialog :visible="true" modal :header="`Пиры: ${employeeName}`" :style="{ width: '860px' }"
          @update:visible="$emit('close')">
    <p class="muted small" style="margin-top:0">
      Итоговый набор: обязательные пиры из команды + дополнительные. Пир с замком —
      его поставил руководитель (или он обязателен из команды), снять нельзя.
      «Сохранить» фиксирует список; задания на оценку рассылает сам переход
      «Начать оценки пиров» (после приёма всех анкет), кнопка «Отправить» — досылка
      на оценках пиров и предоценок.
    </p>

    <!-- область правки (приказ 22.12: «надо сделать выбор, что мы редактируем -
         базу или конкретный открытый цикл»): база — источник новых циклов,
         набор цикла — корректировка поверх базы -->
    <div class="scope-row">
      <span class="muted small">Редактируем:</span>
      <SelectButton v-model="scopeMode" :options="scopeOptions" option-label="label"
                    option-value="value" :allow-empty="false" size="small"
                    data-testid="peer-scope" />
      <span class="muted small" data-testid="peer-scope-note">{{ scopeNote }}</span>
    </div>

    <div v-if="scopeCycle" class="cycle-line">
      Цикл: <b>{{ scopeCycle.name }}</b> · {{ stageLabel }}
      <!-- order:33: «отправка закрыта стадией» не читалось — названо, что закрыто,
           на какой стадии и что делать -->
      <Tag v-if="!canSend" severity="secondary" v-tooltip.top="{ value: sendClosed, class: 'tip-wide' }">
        отправка пиров закрыта
      </Tag>
    </div>

    <!-- блок добавления — и для сотрудника без пиров: это тот самый случай находки
         «нет пиров» (21.12: у пустого набора добавить было не из чего) -->
    <div v-if="loaded" class="peer-grid">
      <div class="peer-col">
        <b class="section-title">Команда / обязательные</b>
        <div class="chips">
          <Tag v-for="p in mandatoryPeers" :key="p.id" v-tooltip.top="p.team || ''"
               class="chip" severity="info">
            {{ p.name }}
            <i v-if="p.locked" class="pi pi-lock chip-lock"
               v-tooltip.top="{ value: 'Поставил руководитель или обязателен из команды\n\nСнять нельзя', class: 'tip-wide' }" />
          </Tag>
          <span v-if="!mandatoryPeers.length" class="muted small">нет обязательных</span>
        </div>

        <b class="section-title" style="margin-top:14px">Дополнительно
          <span class="muted small">({{ extraPeers.length }})</span></b>
        <div class="chips">
          <Tag v-for="p in extraPeers" :key="p.id" class="chip" severity="success">
            {{ p.name }}
            <!-- замок у поставленного руководителем (приказ 22.12: «снять из
                 корректного набора, который предвыбран администратором - нельзя
                 сотруднику, ну и рукль если поставил, то тоже нельзя») -->
            <i v-if="p.locked" class="pi pi-lock chip-lock"
               v-tooltip.top="'Поставил руководитель — снять нельзя'" />
            <i v-else class="pi pi-times chip-x" title="Убрать из списка" @click="removeLocal(p.id)" />
          </Tag>
          <span v-if="!extraPeers.length" class="muted small">
            только обязательные пиры из команды
          </span>
        </div>
      </div>

      <div class="peer-col">
        <b class="section-title">Добавить сотрудника</b>
        <Select v-model="addId" :options="addable" option-label="name" option-value="id"
                  placeholder="Поиск по ФИО" filter size="small" class="w100" append-to="body"
                  :filter-fields="['name']" />
        <Button label="Добавить в список" size="small" text :disabled="!addId"
                style="margin-top:8px" @click="addLocal" />

        <!-- что делает «Отправить» — только когда кнопка доступна: рядом с закрытой отправкой
             пояснение живёт в подсказке метки (order:33) -->
        <div v-if="canSend" class="hint-box muted small" data-testid="peer-send-hint">
          Отправка заданий: новые пиры получают задания, по несданным оценкам приходит
          повторное уведомление; уже отправленные оценки не затрагиваются.
        </div>
      </div>
    </div>

    <div class="actions-row">
      <Button label="Сохранить" size="small" :disabled="!dirty" :loading="busy"
              v-tooltip.top="dirty ? 'Сохранить изменения списка' : 'Изменений нет'"
              @click="save" />
      <!-- отправка заданий — только для набора конкретного цикла: у базы цикла нет -->
      <Button v-if="scopeMode !== 'base'" label="Отправить" size="small" severity="info"
              :disabled="!canSend || dirty" :loading="sendBusy"
              v-tooltip.top="{ value: sendTooltip, class: 'tip-wide' }" @click="send" />
      <span v-if="dirty" class="muted small">есть несохранённые изменения</span>
      <span v-if="lastResult" class="muted small">{{ lastResult }}</span>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { reviewsApi, staffApi } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { CYCLE_STAGE_NAMES, isActiveCycle, isSendWindow, sendWindowClosedReason } from '../domain/cycle'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ employeeId: number; employeeName: string; team?: string | null;
                            /** цикл, в который правятся пиры; без него — стартуем с базы
                             *  (карточка цикла передаёт СВОЙ цикл: пиры живут в цикле) */
                            cycleId?: number | null }>()
// saved — список сохранён (мастер запуска перечитывает проверку находок)
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved'): void }>()

const auth = useAuth()
const toast = useToast()
/** открытые циклы сотрудника — варианты области правки (1–2) */
const openCycles = ref<{ id: number; name: string; stage: string }[]>([])
/** область правки: 'base' или id открытого цикла */
const scopeMode = ref<number | 'base'>('base')
const scopeCycle = computed(() =>
  scopeMode.value === 'base' ? null : openCycles.value.find((c) => c.id === scopeMode.value) || null)
const scopeOptions = computed(() => [
  { value: 'base' as const, label: 'База' },
  ...openCycles.value.map((c) => ({ value: c.id, label: `Цикл: ${c.name}` })),
])
const scopeNote = computed(() => scopeMode.value === 'base'
  ? 'база — стартовый набор для новых циклов'
  : `корректировки набора в цикле «${scopeCycle.value?.name ?? ''}»`)
// baseline — сохранённый на сервере итоговый набор; current — редактируемый локально;
// locked — поставленные руководителем/обязательные: сотрудник снять не может
const baseline = ref<number[]>([])
const current = ref<number[]>([])
const lockedIds = ref<Set<number>>(new Set())
const people = ref<Map<number, { id: number; name: string; team: string | null }>>(new Map())
const addId = ref<number | null>(null)
const busy = ref(false)
const sendBusy = ref(false)
const lastResult = ref('')
const loaded = ref(false)

function diff(a: number[], b: number[]): number[] {
  const sb = new Set(b)
  return a.filter((x) => !sb.has(x))
}

const dirty = computed(() =>
  diff(baseline.value, current.value).length > 0
  || diff(current.value, baseline.value).length > 0)
const peerOf = (id: number) => ({ id, name: people.value.get(id)?.name || `#${id}`,
  team: people.value.get(id)?.team || null, locked: lockedIds.value.has(id) })
const mandatoryPeers = computed(() =>
  current.value
    .filter((id) => people.value.get(id)?.team === props.team)
    .map(peerOf)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru')))
const extraPeers = computed(() =>
  current.value
    .filter((id) => people.value.get(id)?.team !== props.team)
    .map(peerOf)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru')))
const addable = computed(() =>
  [...people.value.values()]
    .filter((p) => p.id !== props.employeeId && !current.value.includes(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru')))

const stageLabel = computed(() => CYCLE_STAGE_NAMES[scopeCycle.value?.stage || ''] || scopeCycle.value?.stage)
// отправлять можно только после перехода «Начать оценки пиров»; почему закрыто — словами
// (на сборе ачивок рассылает сам переход, order:80)
const sendClosed = computed(() => sendWindowClosedReason(scopeCycle.value?.stage))
const canSend = computed(() =>
  !!scopeCycle.value && auth.can('ROLE_C_PEER_ASSIGNMENT') && isSendWindow(scopeCycle.value.stage))
const sendTooltip = computed(() => {
  if (dirty.value) return 'Сначала сохраните список'
  if (!auth.can('ROLE_C_PEER_ASSIGNMENT')) return 'Доступно руклям'
  return canSend.value ? 'Разослать задания по итоговому набору пиров' : sendClosed.value
})

function addLocal() {
  if (!addId.value || current.value.includes(addId.value)) return
  current.value = [...current.value, addId.value]
  addId.value = null
}

function removeLocal(id: number) {
  if (lockedIds.value.has(id)) return // снятие запрещено: контроль и на сервере
  current.value = current.value.filter((x) => x !== id)
}

onMounted(async () => {
  const cycles = await reviewsApi.cycles()
  openCycles.value = cycles.filter((c: { stage: string }) => isActiveCycle(c.stage))
  // явный цикл важнее «активного/первого»: пиры правятся в том цикле, из которого
  // открыли модалку; без цикла стартуем с базы (карточка сотрудника)
  scopeMode.value = props.cycleId != null && openCycles.value.some((c) => c.id === props.cycleId)
    ? props.cycleId : 'base'
  const all = await staffApi.listEmployees({ scope: 'all' })
  people.value = new Map(all.map((e: any) =>
    [e.id, { id: e.id, name: e.full_name, team: e.org_unit }]))
  await reloadScope()
  loaded.value = true
})

/** смена области — перечитываем набор той области, что выбрали */
watch(scopeMode, () => { if (loaded.value) void reloadScope() })

async function reloadScope() {
  try {
    const r = scopeMode.value === 'base'
      ? await reviewsApi.peerBase(props.employeeId)
      : await reviewsApi.peerSelections(props.employeeId, scopeMode.value)
    baseline.value = [...r.merged.final.map((p) => p.id)]
    current.value = [...baseline.value]
    lockedIds.value = new Set(r.merged.final.filter((p) => p.locked).map((p) => p.id))
    // имя пира может не быть в кадровом списке (например, уволен) — серверное имя
    for (const p of r.merged.final) {
      if (!people.value.has(p.id)) people.value.set(p.id, { id: p.id, name: p.name, team: null })
    }
  } catch { /* raise уже показал ошибку; модалка остаётся открытой */ }
}

async function save() {
  if (scopeMode.value === 'base') {
    busy.value = true
    try {
      await reviewsApi.savePeerBase(props.employeeId, [...current.value])
      baseline.value = [...current.value]
      lastResult.value = 'база пиров сохранена'
      toast.add({ severity: 'success', summary: 'База пиров сохранена', life: 4000 })
      emit('saved')
    } catch { /* отказ (например, лимиты) тостит глобальный канал */ } finally { busy.value = false }
    return
  }
  busy.value = true
  try {
    if (props.employeeId === auth.me?.employee_id) {
      // свой набор в цикле сотрудник правит своим запросом (права решает сервер)
      await reviewsApi.savePeers(scopeMode.value, [...current.value])
    } else {
      await reviewsApi.managerEditPeers(props.employeeId, {
        cycle_id: scopeMode.value,
        add_ids: diff(current.value, baseline.value),
        remove_ids: diff(baseline.value, current.value),
      })
    }
    baseline.value = [...current.value]
    lastResult.value = 'список сохранён'
    toast.add({ severity: 'success', summary: 'Список пиров сохранён', life: 4000 })
    emit('saved')
  } catch { /* см. выше */ } finally { busy.value = false }
}

async function send() {
  const c = scopeCycle.value
  if (!c || !canSend.value || dirty.value) return
  sendBusy.value = true
  try {
    const r = await reviewsApi.sendAssignments({
      cycle_id: c.id, employee_ids: [props.employeeId],
    })
    lastResult.value = `заданий создано: ${r.created}, уведомлено: ${r.notified}`
    toast.add({ severity: 'success', summary: 'Задания отправлены', life: 4000 })
  } catch { /* raise уже показал ошибку */ } finally { sendBusy.value = false }
}
</script>

<style scoped>
.scope-row { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
/* варианты «Цикл: <имя>» длинные — на узком экране переносятся строками, а не
   растягивают окно шире экрана (К10) */
.scope-row :deep(.p-selectbutton) { flex-wrap: wrap; max-width: 100%; }
.cycle-line { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; font-size: 0.88rem; }
.peer-grid { display: grid; grid-template-columns: 1.5fr 1fr; gap: 18px; }
.section-title { display: block; font-size: 0.82rem; margin-bottom: 6px; color: var(--t-text-muted); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border-radius: 12px; }
.chip-x { margin-left: 6px; cursor: pointer; }
.chip-lock { margin-left: 6px; font-size: 0.75rem; }
.hint-box { margin-top: 14px; border: 1px dashed var(--t-border); border-radius: 8px; padding: 8px 10px; }
.actions-row { display: flex; align-items: center; gap: 12px; margin-top: 16px; }
.w100 { width: 100%; }
@media (max-width: 760px) { .peer-grid { grid-template-columns: 1fr; } }
</style>

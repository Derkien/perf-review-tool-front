<template>
  <!-- Назначение руководителя подразделения у нас (change org-unit-heads): исполнение
       обязанностей до прихода кадра. Кандидаты — активные сотрудники не из подчинённых
       подразделений (руководить подразделением из подчинённого нельзя — то же правило,
       что в бэке); воздействие — до нажатия. Назначение живёт, пока кадровый пакет не
       приносит руководителя подразделения. Ошибки запроса — инлайн (глобальный тост уже
       показал endpoints — вторым каналом не дублируем). -->
  <Dialog v-model:visible="visible" modal :header="header" :style="{ width: '560px', maxWidth: '94vw' }"
          data-testid="unit-head-dialog">
    <p v-if="loading" class="state muted" data-testid="unit-head-loading">Загрузка сотрудников…</p>

    <p v-else-if="loadError" class="state state-error" data-testid="unit-head-error">
      Сотрудники не загрузились — закройте окно и откройте снова.</p>

    <div v-else class="head-body">
      <p class="impact">Кого: <b>{{ unit?.path }}</b> — назначить руководителя у себя.</p>
      <label class="field">
        <span class="field-label">Сотрудник</span>
        <Select v-model="pick" :options="options" option-label="label" option-value="value" filter
                class="w100" :disabled="!options.length" data-testid="unit-head-pick"
                aria-label="Сотрудник"
                :placeholder="options.length ? 'Выберите сотрудника' : 'Назначить некого'" />
      </label>
      <p v-if="!options.length" class="state muted" data-testid="unit-head-empty">
        Активных сотрудников вне подчинённых подразделений нет — назначать некого.</p>
      <p class="eyebrow">Что будет</p>
      <ul class="effects">
        <li>подразделение покажет руководителя с пометкой «назначен у нас»;</li>
        <li>назначение снимется, когда кадровый пакет принесёт руководителя — из книги
          или выведенного; предпросмотр импорта назовёт снятие до применения;</li>
        <li>назначение запишется в журнал аудита.</li>
      </ul>
      <Message v-if="actionError" severity="error" :closable="false" data-testid="unit-head-action-error">
        {{ actionError }}
      </Message>
    </div>

    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="unit-head-cancel"
              @click="visible = false" />
      <Button label="Назначить" :loading="busy" :disabled="loading || loadError || !pick"
              data-testid="unit-head-confirm" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { staffApi, type Employee, type OrgUnit } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { orgSubtreeIds } from '../composables/useOrgUnits'

const props = defineProps<{
  /** подразделение, которому назначают руководителя */
  unit: OrgUnit | null
  /** справочник подразделений — подчинённые исключаются из кандидатов */
  units: OrgUnit[]
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ changed: [employeeName: string] }>()

const employees = ref<Employee[]>([])
const loading = ref(false)
const loadError = ref(false)
const busy = ref(false)
const pick = ref<number | null>(null)
const actionError = ref<string | null>(null)

const header = computed(() => `Назначить руководителя${props.unit ? ` · ${props.unit.name}` : ''}`)

/** кандидаты — активные сотрудники не из подчинённых подразделений */
const options = computed(() => {
  const unit = props.unit
  if (!unit) return []
  const below = orgSubtreeIds(props.units, unit.id)
  const pathOf = new Map(props.units.map((u) => [u.id, u.path] as const))
  return employees.value
    .filter((e) => e.org_unit_id == null || e.org_unit_id === unit.id || !below.has(e.org_unit_id))
    .map((e) => ({ value: e.id, label: `${e.full_name} — ${pathOf.get(e.org_unit_id ?? -1) || e.org_unit}` }))
})

async function load() {
  loading.value = true
  loadError.value = false
  try {
    // все активные сотрудники: охват списка по умолчанию сужается до подчинённых
    employees.value = await staffApi.listEmployees({ active: true, scope: 'all' })
  } catch {
    // ошибку уже показал raise; окно остаётся с явным состоянием ошибки
    loadError.value = true
  } finally {
    loading.value = false
  }
}

watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия до запроса — никакого выбора прежнего подразделения
  employees.value = []
  pick.value = null
  actionError.value = null
  busy.value = false
  void load()
})

async function submit() {
  const unit = props.unit
  if (!unit || pick.value === null) return
  busy.value = true
  actionError.value = null
  try {
    const head = await staffApi.setOrgUnitHead(unit.id, pick.value)
    visible.value = false
    emit('changed', head.head_name || '')
  } catch (e) {
    // текст бэка (409/422) — инлайн; глобальный тост уже показал raise
    actionError.value = errMsg(e)
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.head-body { display: flex; flex-direction: column; gap: 10px; }
.impact { margin: 0; font-size: 0.9rem; color: var(--t-text); }
.eyebrow { margin: 4px 0 0; font-size: 0.78rem; font-weight: 600; text-transform: uppercase;
  letter-spacing: 0.04em; color: var(--t-text-subtle); }
.effects { list-style: disc; margin: 0; padding-left: 18px; font-size: 0.85rem; color: var(--t-text-2); }
.effects li { line-height: 1.45; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.w100 { width: 100%; }
.state { margin: 0; font-size: 0.85rem; }
.state-error { color: var(--t-warn); }
.muted { color: var(--t-text-subtle); }
</style>

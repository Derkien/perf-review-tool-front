<template>
  <!-- Матрица «право × роль» (change access-rights-matrix): строки — права каталога
       по областям (группирующая строка области), колонки — роли кроме суперпользователя.
       Ячейка — ToggleSwitch с тремя состояниями (базовое / добавлено / снято); клик
       меняет черновик страницы, сохранение — одним PUT полного словаря. Код права —
       только в подсказке у названия (спека: коды не основной текст) -->
  <section data-testid="rights-matrix">
    <p v-if="loadError" class="muted small" data-testid="rights-load-error" style="margin:0 0 8px">
      Каталог прав не загрузился — нажмите «Обновить».</p>
    <p class="muted small" style="margin:0 0 8px">
      Администратор — все права, матрицей не настраивается. Включено — право действует:
      без пометки — базовое право роли, «добавлено» — сверх базового набора, «снято» —
      базовое право отключено.
    </p>

    <!-- узкий экран: колонка только выбранной роли, черновик и сохранение общие -->
    <div v-if="narrow" class="role-picker" data-testid="rights-role-picker-row">
      <span class="muted small">Роль:</span>
      <SelectButton v-model="narrowRole" :options="roleOptions" option-label="label"
                    option-value="value" :allow-empty="false" size="small"
                    data-testid="rights-role-picker" />
    </div>

    <AppTable :value="rows" size="small" row-key="key" :rows="100" table-testid="rights-matrix-table"
              :loading="loading" scrollable :row-class="rowClass">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: право, описание, код" size="small" class="w100"
                     data-testid="filter-rights-q" />
        </span>
      </template>
      <template #quick>
        <FilterChips :model-value="onlyDiff ? ['diff'] : []" :multiple="false"
                     testid="rights-chip" aria-label="Отличия от базовых прав"
                     :options="[{ value: 'diff', label: 'Только отличия от базовых', count: diffRows.length }]"
                     @update:model-value="onlyDiff = $event.includes('diff')" />
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Перечитать каталог прав'"
                data-testid="rights-refresh" @click="reload" />
      </template>

      <Column header="Право" frozen :style="narrow ? 'min-width: 0' : 'min-width: 360px'">
        <template #body="{ data: row }">
          <h3 v-if="row.kind === 'group'" class="group-cell">{{ row.name }}</h3>
          <div v-else class="perm-cell">
            <span class="perm-title" v-tooltip.top="row.p.code">{{ row.p.title }}</span>
            <span class="muted small perm-desc">{{ row.p.description }}</span>
            <span v-if="where(row.p.code).length" class="perm-where">
              <span class="muted small">Где действует:</span>
              <router-link v-for="s in where(row.p.code)" :key="s.to" :to="s.to" class="ulink"
                           :data-testid="`right-where-${row.p.code}`">{{ s.label }}</router-link>
            </span>
            <span v-else class="muted small perm-where">Своего раздела нет — действует внутри других экранов</span>
          </div>
        </template>
      </Column>
      <Column v-for="role in visibleRoles" :key="role.code" style="min-width: 130px">
        <template #header>
          <div class="role-head" v-tooltip.top="{ value: role.description, class: 'tip-wide' }">
            <span>{{ roleLabel(role.code) }}</span>
            <router-link :to="`/admin/users?role=${role.code}`" class="ulink small"
                         :data-testid="`role-users-${role.code}`"
                         v-tooltip.top="'Пользователи роли — открыть «Пользователи и роли»'">
              {{ role.users_count }}
            </router-link>
          </div>
        </template>
        <template #body="{ data: row }">
          <div v-if="row.kind === 'perm'" class="cell" :class="`cell-${cellState(role.code, row.p.code)}`"
               v-tooltip.top="cellHint(cellState(role.code, row.p.code))">
            <ToggleSwitch :model-value="cellOn(role.code, row.p.code)"
                          :data-testid="`cell-${role.code}-${row.p.code}`"
                          :aria-label="`${row.p.title} — ${roleLabel(role.code)}`"
                          @update:model-value="toggle(role.code, row.p.code, $event)" />
            <span v-if="cellState(role.code, row.p.code) === 'added'" class="cell-mark">добавлено</span>
            <span v-else-if="cellState(role.code, row.p.code) === 'removed'" class="cell-mark off">снято</span>
          </div>
        </template>
      </Column>
    </AppTable>

    <!-- черновик изменений: прибит к низу экрана, пока есть изменения -->
    <div v-if="draftCount" class="draft-tray" data-testid="rights-tray">
      <div class="tray-info">
        <b data-testid="rights-tray-count">Изменения: {{ draftCount }}</b>
        <div v-for="(line, i) in trayLines" :key="i" class="small tray-line">{{ line }}</div>
      </div>
      <div class="tray-acts">
        <Button label="Отменить" severity="secondary" text size="small"
                data-testid="rights-tray-cancel" @click="draft = {}" />
        <Button label="Сохранить" severity="success" size="small" :loading="saving"
                data-testid="rights-tray-save" @click="save" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import FilterChips from './FilterChips.vue'
import InputText from 'primevue/inputtext'
import SelectButton from 'primevue/selectbutton'
import ToggleSwitch from 'primevue/toggleswitch'
import AppTable from './AppTable.vue'
import { adminApi, type PermissionDef, type PermissionsCatalog, type PermissionsRole } from '../api/endpoints'
import { useAppConfirm, type ConfirmDetails } from '../composables/useAppConfirm'
import { roleLabel } from '../domain/roles'
import { rightSections, sectionsForCodes } from '../domain/rights'
import { plural } from '../domain/plural'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirm = useAppConfirm()

const catalog = ref<PermissionsCatalog | null>(null)
const loading = ref(false)
const loadError = ref(false)

// --- роли: колонки — все, кроме суперпользователя (все права, матрицей не настраивается) ---
const roles = computed<PermissionsRole[]>(() => (catalog.value?.roles || [])
  .filter((r) => r.code !== (catalog.value?.superuser_role || 'admin')))
const roleCodes = computed(() => roles.value.map((r) => r.code))
const permByCode = computed(() =>
  new Map((catalog.value?.permissions || []).map((p) => [p.code, p])))

// --- узкий экран (≤ 800 px): одна колонка выбранной роли ---
const narrow = ref(false)
const narrowRole = ref('')
let mq: MediaQueryList | null = null
const mqApply = () => { narrow.value = !!mq?.matches }
onMounted(() => {
  mq = window.matchMedia('(max-width: 800px)')
  mqApply()
  mq.addEventListener('change', mqApply)
})
onBeforeUnmount(() => mq?.removeEventListener('change', mqApply))
const roleOptions = computed(() => roles.value.map((r) => ({ label: roleLabel(r.code), value: r.code })))
const visibleRoles = computed(() =>
  narrow.value ? roles.value.filter((r) => r.code === narrowRole.value) : roles.value)

// --- состояния ячеек: черновик перекрывает сохранённый каталог ---
const draft = ref<Record<string, Record<string, boolean>>>({})
const savedEffective = (role: string, code: string): boolean =>
  !!permByCode.value.get(code)?.effective[role]
function cellOn(role: string, code: string): boolean {
  const d = draft.value[role]
  return d && code in d ? d[code] : savedEffective(role, code)
}
function cellState(role: string, code: string): 'base' | 'added' | 'removed' | 'off' {
  const base = !!permByCode.value.get(code)?.base[role]
  const on = cellOn(role, code)
  if (on && base) return 'base'
  if (on) return 'added'
  if (base) return 'removed'
  return 'off'
}
const CELL_HINTS: Record<string, string> = {
  base: 'Базовое право роли',
  added: 'Добавлено сверх базового набора роли',
  removed: 'Снято базовое право — после сохранения перестанет действовать',
  off: 'Права нет',
}
const cellHint = (state: string) => CELL_HINTS[state] || ''

function toggle(role: string, code: string, value: boolean) {
  draft.value = { ...draft.value, [role]: { ...(draft.value[role] || {}), [code]: value } }
}

// --- поиск и «Только отличия от базовых»: строки матрицы ---
const q = ref('')
const onlyDiff = ref(false)
type Row = { kind: 'group'; key: string; name: string }
        | { kind: 'perm'; key: string; p: PermissionDef }
const matches = (p: PermissionDef): boolean => {
  const s = q.value.trim().toLowerCase()
  if (onlyDiff.value && !roleCodes.value.some((r) => {
    const st = cellState(r, p.code)
    return st === 'added' || st === 'removed'
  })) return false
  return !s || [p.title, p.description, p.code]
    .some((v) => v && v.toLowerCase().includes(s))
}
const rows = computed<Row[]>(() => {
  if (!catalog.value) return []
  const byGroup = new Map<string, PermissionDef[]>()
  for (const p of catalog.value.permissions) {
    if (!byGroup.has(p.group)) byGroup.set(p.group, [])
    byGroup.get(p.group)!.push(p)
  }
  const out: Row[] = []
  for (const [name, perms] of byGroup) {
    const visible = perms.filter(matches)
    if (!visible.length) continue
    out.push({ kind: 'group', key: `group:${name}`, name })
    for (const p of visible) out.push({ kind: 'perm', key: p.code, p })
  }
  return out
})
/** строки-области — фоном группы (row-class DataTable) */
const rowClass = (data: object) => ((data as Row).kind === 'group' ? 'rights-group-row' : '')

const where = (code: string) => rightSections(code)
const diffRows = computed(() => (catalog.value?.permissions || []).filter((p) =>
  roleCodes.value.some((r) => ['added', 'removed'].includes(cellState(r, p.code)))))

// --- черновик: трей с числом и составом изменений ---
const draftDiffs = computed(() => {
  const out: { role: string; code: string; value: boolean }[] = []
  for (const [role, d] of Object.entries(draft.value)) {
    for (const [code, value] of Object.entries(d)) {
      if (value === savedEffective(role, code)) continue
      out.push({ role, code, value })
    }
  }
  return out
})
const draftCount = computed(() => draftDiffs.value.length)
const trayLines = computed(() => roleCodes.value.map((role) => {
  const plus = draftDiffs.value.filter((d) => d.role === role && d.value)
    .map((d) => `+${permByCode.value.get(d.code)?.title || d.code}`)
  const minus = draftDiffs.value.filter((d) => d.role === role && !d.value)
    .map((d) => `−${permByCode.value.get(d.code)?.title || d.code}`)
  if (!plus.length && !minus.length) return null
  const parts = [...plus, ...minus].join(', ')
  return `${roleLabel(role)}: ${parts}`
}).filter(Boolean) as string[])

/** роль после сохранения: сохранённые эффективные коды минус снятые плюс добавленные */
function codesAfter(role: string): string[] {
  const before = (catalog.value?.permissions || [])
    .filter((p) => savedEffective(role, p.code)).map((p) => p.code)
  const changed = draftDiffs.value.filter((d) => d.role === role)
  const lost = new Set(changed.filter((d) => !d.value).map((d) => d.code))
  const gained = changed.filter((d) => d.value).map((d) => d.code)
  return [...before.filter((c) => !lost.has(c)), ...gained]
}

/** воздействие сохранения по каждой роли — для окна подтверждения */
const saveImpact = computed<ConfirmDetails[]>(() => roles.value.flatMap((role) => {
  const changed = draftDiffs.value.filter((d) => d.role === role.code)
  if (!changed.length) return []
  const gained = changed.filter((d) => d.value)
    .map((d) => permByCode.value.get(d.code)?.title || d.code)
  const lost = changed.filter((d) => !d.value)
    .map((d) => permByCode.value.get(d.code)?.title || d.code)
  const before = new Set(sectionsForCodes(
    (catalog.value?.permissions || []).filter((p) => savedEffective(role.code, p.code)).map((p) => p.code))
    .map((s) => s.to))
  const after = new Set(sectionsForCodes(codesAfter(role.code)).map((s) => s.to))
  const appear = sectionsForCodes(changed.filter((d) => d.value).map((d) => d.code))
    .filter((s) => !before.has(s.to)).map((s) => s.label)
  const disappear = sectionsForCodes(changed.filter((d) => !d.value).map((d) => d.code))
    .filter((s) => !after.has(s.to)).map((s) => s.label)
  const items = [
    gained.length && { label: `получат: ${gained.join(', ')}` },
    lost.length && { label: `потеряют: ${lost.join(', ')}` },
    appear.length && { label: `разделы появятся: ${appear.join(', ')}` },
    disappear.length && { label: `пропадут: ${disappear.join(', ')}` },
  ].filter(Boolean) as { label: string }[]
  return [{
    label: `${roleLabel(role.code)} (${role.users_count} `
      + `${plural(role.users_count, 'пользователь', 'пользователя', 'пользователей')}):`,
    items,
  }]
}))

/** полный словарь явных значений — единственный формат PUT (список — 422) */
const fullMatrix = computed<Record<string, Record<string, boolean>>>(() => {
  const out: Record<string, Record<string, boolean>> = {}
  for (const role of roles.value) {
    const d: Record<string, boolean> = {}
    for (const p of catalog.value?.permissions || []) d[p.code] = cellOn(role.code, p.code)
    out[role.code] = d
  }
  return out
})

const saving = ref(false)
async function save() {
  if (!draftCount.value) return
  const ok = await confirm.ask({
    header: 'Применить изменения прав?',
    message: 'Матрица применяется целиком: сохранённое явное значение авторитетно, '
      + 'снятое право перестаёт действовать сразу.',
    details: saveImpact.value,
    okLabel: 'Сохранить',
  })
  if (ok === null) return
  saving.value = true
  try {
    await adminApi.putSettings({ role_permissions: fullMatrix.value })
    toast.add({ severity: 'success', summary: 'Права применены', life: 4000 })
    draft.value = {}
    await reload()
  } finally {
    saving.value = false
  }
}

// уход с раздела с несохранёнными изменениями — подтверждение (смена раздела админки —
// update того же роут-рекорда, выход из админки — leave)
async function guard(): Promise<boolean> {
  if (!draftCount.value) return true
  const ok = await confirm.ask({
    header: 'Покинуть раздел с несохранёнными изменениями?',
    message: `Изменений прав: ${draftCount.value}. Без сохранения они пропадут.`,
    okLabel: 'Уйти без сохранения',
  })
  return ok !== null
}
onBeforeRouteUpdate(async () => guard())
onBeforeRouteLeave(async () => guard())

async function reload() {
  loading.value = true
  loadError.value = false
  try {
    catalog.value = await adminApi.permissionsCatalog()
    if (!narrowRole.value) narrowRole.value = roles.value[0]?.code || ''
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
onMounted(reload)
</script>

<style scoped>
.role-picker { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; }
/* на узком экране роли переносятся рядами — пикер не выносит страницу */
.role-picker :deep(.p-selectbutton) { flex-wrap: wrap; }
.group-cell { margin: 6px 0 2px; font-size: 0.92rem; }
.perm-cell { display: flex; flex-direction: column; gap: 1px; padding: 3px 0; }
.perm-title { font-weight: 500; }
.perm-desc { max-width: 330px; }
/* узкий экран: колонка права по содержимому — обе колонки влезают без прокрутки */
@media (max-width: 800px) {
  .perm-desc { max-width: none; }
}
.perm-where { display: flex; flex-direction: column; gap: 0; font-size: 0.78rem; }
.perm-where .ulink { align-self: flex-start; color: #2563eb; text-decoration: none; }
.perm-where .ulink:hover { text-decoration: underline; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.small { font-size: 0.78rem; }
.muted { color: #64748b; }
.role-head { display: flex; flex-direction: column; align-items: center; gap: 1px; }
.cell { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.cell-mark { font-size: 0.68rem; color: #2563eb; white-space: nowrap; }
.cell-mark.off { color: #b45309; }
/* строка области — группирующая: фон и верхний отступ */
.rights-group-row > td { background: #f8fafc; }
.rights-group-row > td:first-child { border-top: 1px solid #e2e8f0; }
/* трей черновика — прибит к низу прокручиваемой области страницы */
.draft-tray { position: sticky; bottom: 0; z-index: 5; display: flex; gap: 16px; align-items: flex-start;
  justify-content: space-between; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px;
  box-shadow: 0 -4px 16px rgba(15, 23, 42, .08); padding: 10px 14px; margin-top: 10px; }
.tray-line { white-space: pre-wrap; }
.tray-acts { display: flex; gap: 8px; flex-shrink: 0; }
</style>

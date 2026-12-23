<template>
  <!-- Матрица «право × роль» (change access-rights-matrix, приёмка 20.12): разделы
       каталога — вкладками, активная — в адресе (?group=…, переживает рефреш).
       Глобальный поиск — по всем разделам сразу: совпадения показываются вкладкой
       «Результаты поиска» с меткой раздела у строки. Проблемы: право без ролей —
       значок у строки, роль без пользователей — значок в заголовке колонки; сводка
       и фильтр — плашка «Только проблемы». Ячейка — ToggleSwitch с тремя состояниями
       (базовое / добавлено / снято); клик меняет черновик страницы, сохранение —
       одним PUT полного словаря. Код права — только в подсказке (коды не основной
       текст). Одна таблица на все вкладки: фильтры живут в блоке фильтров таблицы,
       testid не дублируются панелями -->
  <section data-testid="rights-matrix">
    <p v-if="loadError" class="muted small" data-testid="rights-load-error" style="margin:0 0 8px">
      Каталог прав не загрузился — нажмите «Обновить».</p>
    <p class="muted small" style="margin:0 0 8px">
      Администратор — все права, матрицей не настраивается. Включено — право действует:
      без пометки — базовое право роли, «добавлено» — сверх базового набора, «снято» —
      базовое право отключено.
    </p>
    <!-- пересечение ролей (change access-role-cards, order:78): подсказка, когда
         у роли-триггера действует право выгрузки — на сервере выгрузка ограничится
         охватом руководителя, что бы ни давала вторая роль. Текст правила — из каталога
         (один источник с карточкой роли и «Моими правами»); рамка — словами матрицы:
         какие роли-колонки касаются и пример (заказчик 23.12: «Матрица прав — подсказка
         пересечения. Если честно, не понял») -->
    <div v-if="intersectionHint" class="warn-note" role="note" data-testid="rights-intersection-hint">
      <i class="pi pi-exclamation-triangle warn-icon" aria-hidden="true" />
      <div>
        <b>Роли {{ quotedRoles(intersectionRoles) }}: выгрузка — только по своим подчинённым</b>
        <p>{{ intersectionHint.restriction }}</p>
        <p>Пример: у пользователя роли {{ quotedRoles(intersectionRoles.slice(0, 1)) }} и «{{ otherRoleLabel }}»,
          включено право выгрузки — в файл попадут только его подчинённые и он сам.</p>
        <p class="muted">Где действует: {{ intersectionHint.applies_to }}</p>
      </div>
    </div>
    <!-- решение без заказчика (design D3.1): EXPORT-право у роли без руководящей
         роли — не пересечение, ограничения нет: выгрузка по всей компании,
         пользователь должен видеть это при выдаче -->
    <div v-if="noScopeHint" class="warn-note" role="note" data-testid="rights-no-scope-hint">
      <i class="pi pi-info-circle warn-icon" aria-hidden="true" />
      <div>
        <b>Роли {{ quotedRoles(noScopeRoles) }} без подчинённых: выгрузка — по всей компании</b>
        <p>Право выгрузки выдано им явно, ограничений нет.</p>
      </div>
    </div>

    <!-- узкий экран: колонка только выбранной роли, черновик и сохранение общие;
         роль — списком: названия длинные, столбик кнопок съедал бы четверть экрана -->
    <div v-if="narrow" class="role-picker" data-testid="rights-role-picker-row">
      <span class="muted small">Роль:</span>
      <Select v-model="narrowRole" :options="roleOptions" option-label="label" option-value="value"
              size="small" class="role-select" input-id="rights-role" data-testid="rights-role-picker" />
    </div>

    <Tabs :value="tabValue" @update:value="onTab">
      <TabList>
        <Tab v-if="searching" :value="SEARCH">Результаты поиска</Tab>
        <Tab v-for="g in groups" :key="g" :value="g" :data-testid="`rights-tab-${slug(g)}`">{{ g }}</Tab>
      </TabList>
    </Tabs>

    <AppTable attention-exempt="агрегат: матрица прав ролей — справочная сводка, действий по строке нет"
              :value="rows" size="small" row-key="key" :rows="100" table-testid="rights-matrix-table"
              :loading="loading" scrollable>
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по всем разделам: право, описание, код" size="small" class="w100"
                     data-testid="filter-rights-q" />
        </span>
      </template>
      <template #quick>
        <FilterChips :model-value="quickFilters" testid="rights-chip" aria-label="Фильтры матрицы прав"
                     :options="[
                       { value: 'diff', label: 'Только отличия от базовых', count: diffRows.length },
                       { value: 'problems', label: 'Только проблемы', count: problemRows.length },
                     ]"
                     @update:model-value="setQuick" />
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Перечитать каталог прав'"
                data-testid="rights-refresh" @click="reload" />
      </template>

      <Column header="Право" frozen :style="narrow ? 'min-width: 0' : 'min-width: 360px'">
        <template #body="{ data: row }">
          <div class="perm-cell">
            <div class="perm-head">
              <span class="perm-title" v-tooltip.top="row.p.code">{{ row.p.title }}</span>
              <i v-if="isProblem(row.p)" class="pi pi-exclamation-triangle warn-icon"
                 :data-testid="`rights-perm-warn-${row.p.code}`" aria-label="Право без ролей"
                 v-tooltip.top="'Кроме администратора этим правом не обладает ни одна роль'" />
            </div>
            <span class="muted small perm-desc">{{ row.p.description }}</span>
            <!-- глобальный поиск: у найденной строки назван её раздел -->
            <Tag v-if="searching" :value="row.p.group" severity="secondary" data-testid="rights-row-group" />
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
            <span class="role-head-name">
              <!-- имя роли — перекрёстная ссылка на карточку (Н5): что собралось под ролью -->
              <RouterLink :to="`/admin/roles/${role.code}`" class="ulink"
                          :data-testid="`role-card-link-${role.code}`">{{ roleLabel(role.code) }}</RouterLink>
              <i v-if="role.users_count === 0" class="pi pi-exclamation-triangle warn-icon"
                 :data-testid="`rights-role-warn-${role.code}`" aria-label="Роль ни на ком не висит"
                 v-tooltip.top="{ value: 'Роль ни на ком не висит\n\nНе назначена ни одному пользователю', class: 'tip-wide' }" />
            </span>
            <router-link :to="`/admin/users?role=${role.code}`" class="ulink small"
                         :data-testid="`role-users-${role.code}`"
                         v-tooltip.top="'Пользователи роли — открыть «Пользователи и роли»'">
              {{ role.users_count }}
            </router-link>
          </div>
        </template>
        <template #body="{ data: row }">
          <div class="cell" :class="`cell-${cellState(role.code, row.p.code)}`"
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
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import FilterChips from './FilterChips.vue'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
import AppTable from './AppTable.vue'
import { adminApi, type PermissionDef, type PermissionsCatalog, type PermissionsRole } from '../api/endpoints'
import { useAppConfirm, type ConfirmDetails } from '../composables/useAppConfirm'
import { useNarrowScreen } from '../composables/useNarrowScreen'
import { roleLabel } from '../domain/roles'
import { rightSections, sectionsForCodes } from '../domain/rights'
import { plural } from '../domain/plural'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirm = useAppConfirm()
const route = useRoute()
const router = useRouter()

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
const narrow = useNarrowScreen()
const narrowRole = ref('')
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

// --- вкладки-разделы каталога: активная в адресе (?group=…), рефреш её сохраняет ---
const SEARCH = '__search__'
const activeGroup = ref('')
const groups = computed(() => [...new Set((catalog.value?.permissions || []).map((p) => p.group))])
/** testid вкладки: кириллица допустима, пробелы — нет */
const slug = (g: string) => g.replaceAll(' ', '-')

// --- поиск по всем разделам и быстрые фильтры ---
const q = ref('')
const onlyDiff = ref(false)
const onlyProblems = ref(false)
const searching = computed(() => q.value.trim().length > 0)
const tabValue = computed(() => (searching.value ? SEARCH : activeGroup.value))

function onTab(v: string | number | undefined) {
  if (v === SEARCH || typeof v !== 'string') return // вкладка результатов активна, пока идёт поиск
  q.value = '' // клик по вкладке — уход из поиска
  activeGroup.value = v
  void router.replace({ query: { ...route.query, group: v } })
}

/** проблема строки: право не выдано ни одной роли (кроме администратора — вне колонок);
 *  черновик учитывается — валидатор живой, снятие последней выдачи подсвечивает сразу */
const isProblem = (p: PermissionDef) => !roleCodes.value.some((r) => cellOn(r, p.code))
const problemRows = computed(() => (catalog.value?.permissions || []).filter(isProblem))

const matches = (p: PermissionDef): boolean => {
  if (onlyProblems.value && !isProblem(p)) return false
  if (onlyDiff.value && !roleCodes.value.some((r) => {
    const st = cellState(r, p.code)
    return st === 'added' || st === 'removed'
  })) return false
  const s = q.value.trim().toLowerCase()
  return !s || [p.title, p.description, p.code]
    .some((v) => v && v.toLowerCase().includes(s))
}

type PermRow = { key: string; p: PermissionDef }
const rows = computed<PermRow[]>(() => {
  if (!catalog.value) return []
  // поиск — по всем разделам независимо от вкладки; без поиска — права активной вкладки
  const pool = searching.value
    ? catalog.value.permissions
    : catalog.value.permissions.filter((p) => p.group === activeGroup.value)
  return pool.filter(matches).map((p) => ({ key: p.code, p }))
})

const quickFilters = computed(() => [
  ...(onlyDiff.value ? ['diff'] : []),
  ...(onlyProblems.value ? ['problems'] : []),
])
function setQuick(values: string[]) {
  onlyDiff.value = values.includes('diff')
  onlyProblems.value = values.includes('problems')
}

const where = (code: string) => rightSections(code)

// --- пересечение ролей (change access-role-cards): реестр — из каталога (сервер),
//     подсказка видна, пока у роли-триггера действует любое право выгрузки
//     (черновик учитывается — как валидатор «проблем») ---
const hasExportOn = (role: string) => (catalog.value?.permissions || [])
  .some((p) => p.code.startsWith('ROLE_EXPORT_') && cellOn(role, p.code))
const intersectionHint = computed(() => (catalog.value?.intersections || [])
  .find((rule) => rule.trigger_roles.some((role) => roleCodes.value.includes(role)
    && hasExportOn(role))))
/** роли-колонки подсказки: роли-триггеры правила, у которых включено право выгрузки */
const intersectionRoles = computed(() => (intersectionHint.value?.trigger_roles || [])
  .filter(hasExportOn))
// роль без руководящей (не входит ни в один набор триггеров реестра) с выданным
// EXPORT-правом: ограничений пересечения нет — выгрузка по всей компании (design D3.1)
const triggerRoles = computed(() => new Set((catalog.value?.intersections || [])
  .flatMap((rule) => rule.trigger_roles)))
const noScopeRoles = computed(() => roleCodes.value
  .filter((role) => !triggerRoles.value.has(role) && hasExportOn(role)))
const noScopeHint = computed(() => noScopeRoles.value.length > 0)
/** пример — парой к руководителю: первая роль без подчинённых (одна выгружает всю компанию) */
const otherRoleLabel = computed(() => roleLabel(
  roles.value.find((r) => !triggerRoles.value.has(r.code))?.code ?? ''))
const quotedRoles = (codes: string[]) => codes.map((c) => `«${roleLabel(c)}»`).join(' и ')
// shortcut: счётчики плашек — по всему каталогу, не под остальными фильтрами;
// апгрейдить, когда у таблицы появится серверная фасетность (правило 02-TABLES)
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
    if (!activeGroup.value || !groups.value.includes(activeGroup.value)) {
      const wanted = route.query.group
      const name = Array.isArray(wanted) ? wanted[0] : wanted
      activeGroup.value = name && groups.value.includes(name) ? name : groups.value[0] || ''
    }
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
.role-picker { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.role-select { flex: 1; min-width: 0; }
.perm-cell { display: flex; flex-direction: column; gap: 1px; padding: 3px 0; }
.perm-head { display: flex; gap: 6px; align-items: center; }
.perm-title { font-weight: 500; }
.warn-icon { color: var(--t-warn); font-size: 0.82rem; flex-shrink: 0; }
.perm-desc { max-width: 330px; }
/* узкий экран: колонка права по содержимому — обе колонки влезают без прокрутки */
@media (max-width: 800px) {
  .perm-desc { max-width: none; }
}
.perm-where { display: flex; flex-direction: column; gap: 0; font-size: 0.78rem; }
.perm-where .ulink { align-self: flex-start; color: var(--t-primary); text-decoration: none; }
.perm-where .ulink:hover { text-decoration: underline; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
/* подсказка над матрицей (как .warn-box «Моих прав»): роли словами, правило из каталога,
   пример, «Касается» — абстрактное «Пересечение ролей: …» не читалось (заказчик 23.12) */
.warn-note { display: flex; gap: 10px; align-items: flex-start; margin: 0 0 8px; font-size: 0.86rem; }
.warn-note p { margin: 4px 0 0; }
.role-head-name .ulink { color: inherit; }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
.role-head { display: flex; flex-direction: column; align-items: center; gap: 1px; }
.role-head-name { display: flex; gap: 4px; align-items: center; }
.cell { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.cell-mark { font-size: 0.68rem; color: var(--t-primary); white-space: nowrap; }
.cell-mark.off { color: var(--t-warn); }
/* трей черновика — прибит к низу прокручиваемой области страницы */
.draft-tray { position: sticky; bottom: 0; z-index: 5; display: flex; gap: 16px; align-items: flex-start;
  justify-content: space-between; background: var(--t-surface); border: 1px solid var(--t-border); border-radius: 10px;
  box-shadow: 0 -4px 16px rgba(var(--t-shadow-rgb), .08); padding: 10px 14px; margin-top: 10px; }
.tray-line { white-space: pre-wrap; }
.tray-acts { display: flex; gap: 8px; flex-shrink: 0; }
</style>

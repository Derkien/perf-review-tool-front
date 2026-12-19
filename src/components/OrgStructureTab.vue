<template>
  <div class="org-structure">
    <!-- Уровни: названия сверху вниз; уровень подразделения — его глубина в дереве.
         Правка — сразу в общие настройки (одна точка правки, аудит) -->
    <section>
      <h2>Уровни</h2>
      <p class="muted org-note">
        Уровень подразделения — его глубина в дереве: корень — первый уровень. Названия уровней —
        колонки кадровой книги после «Грейд»: книга строит подразделения по пути. Уровень, где
        уже есть подразделения, снять нельзя.
      </p>
      <AppTable :value="levelRows" row-key="pos" size="small" table-testid="org-levels"
                :loading="saving" empty-text="Уровней нет — добавьте первый">
        <Column header="№" style="width: 56px">
          <template #body="{ index }">{{ index + 1 }}</template>
        </Column>
        <Column header="Уровень">
          <template #body="{ data }">
            <InputText v-model="data.name" size="small" class="w100"
                       :data-testid="`org-level-name-${data.pos}`" />
          </template>
        </Column>
        <Column header="Подразделений" style="width: 150px">
          <template #body="{ data }">
            <span :data-testid="`org-level-units-${data.pos}`">{{ unitsAt(data.pos + 1) }}</span>
          </template>
        </Column>
        <Column header="Действия" style="width: 230px">
          <template #body="{ data }">
            <span class="acts">
              <i class="pi pi-arrow-up act" role="button" aria-label="Выше" v-tooltip.top="'Выше'"
                 :class="{ 'act-off': data.pos === 0 }" :data-testid="`org-level-up-${data.pos}`"
                 @click="move(data.pos, -1)" />
              <i class="pi pi-arrow-down act" role="button" aria-label="Ниже" v-tooltip.top="'Ниже'"
                 :class="{ 'act-off': data.pos === levelRows.length - 1 }"
                 :data-testid="`org-level-down-${data.pos}`" @click="move(data.pos, 1)" />
              <!-- удалить — только последний уровень и только пустый: на остальных лежат подразделения -->
              <i v-if="data.pos === levelRows.length - 1 && unitsAt(data.pos + 1) === 0"
                 class="pi pi-trash act danger" role="button" aria-label="Удалить уровень"
                 v-tooltip.top="'Удалить пустой уровень'" :data-testid="`org-level-remove-${data.pos}`"
                 @click="remove(data.pos)" />
            </span>
          </template>
        </Column>
      </AppTable>
      <div class="add-level">
        <InputText v-model="newLevel" placeholder="Название нового уровня" size="small"
                   data-testid="org-level-new" @keyup.enter="add" />
        <Button label="Сохранить название" size="small" outlined :disabled="!renamed || saving"
                data-testid="org-level-save" @click="rename" />
        <Button label="Добавить уровень" size="small" outlined :disabled="!newLevel.trim() || saving"
                data-testid="org-level-add" @click="add" />
      </div>
    </section>

    <!-- Дерево подразделений — таблицей: отступ глубины, уровень, путь, число сотрудников
         (подразделения приносит кадровая книга; здесь только чтение). Руководитель —
         из книги, выведен из линейных руководителей или назначен у нас (ИО) -->
    <section>
      <h2>Подразделения</h2>
      <p class="muted org-note">
        Подразделения приходят из кадровой книги и строятся по пути (родитель → название);
        сотрудник привязывается к самому глубокому заполненному. Выбор подразделения в любом
        фильтре означает подразделение вместе со всеми вложенными.
      </p>
      <p class="muted org-note">
        Руководитель подразделения приходит из кадровой книги: колонка «Руководитель
        подразделения» или вывод по линейным руководителям сотрудников. Исполняющего
        обязанности до прихода кадра можно назначить здесь — назначение снимется, когда
        кадровый пакет принесёт руководителя.
      </p>
      <AppTable :value="unitRows" size="small" table-testid="org-units" :loading="loading"
                empty-text="Подразделений нет — загрузите кадровую книгу">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="q" placeholder="Подразделение или путь" size="small" class="w100"
                       data-testid="org-unit-q" />
          </span>
        </template>
        <Column header="Подразделение">
          <template #body="{ data }">
            <span class="unit-name" :style="{ paddingLeft: `${(data.level - 1) * 20}px` }"
                  :data-testid="`org-unit-${data.id}`">
              <i v-if="data.level > 1" class="pi pi-angle-right unit-branch" />{{ data.name }}
            </span>
          </template>
        </Column>
        <Column header="Руководитель">
          <template #body="{ data }">
            <span class="unit-head" :data-testid="`org-unit-head-${data.id}`">
              <template v-if="data.head_employee_id">
                <span>{{ data.head_name }}</span>
                <Tag :value="sourceLabel(data.head_source)"
                     :severity="data.head_source === 'manual' ? 'warn' : 'secondary'"
                     v-tooltip.top="headTip(data.head_source)" />
              </template>
              <span v-else class="muted">нет руководителя</span>
            </span>
          </template>
        </Column>
        <Column header="Уровень" sortable sort-field="level" style="width: 170px">
          <template #body="{ data }"><Tag :value="levelName(data.level)" severity="secondary" /></template>
        </Column>
        <Column header="Путь" sortable sort-field="path" style="min-width: 280px">
          <template #body="{ data }">{{ data.path }}</template>
        </Column>
        <Column header="Сотрудников" sortable sort-field="employees_total" style="width: 210px">
          <template #body="{ data }">
            <span :data-testid="`org-unit-count-${data.id}`">{{ data.employees }}</span>
            <span class="muted"> · с вложенными {{ data.employees_total }}</span>
          </template>
        </Column>
        <!-- назначить — только подразделению без руководителя (назначение у нас — ИО до
             прихода кадра); снять — только назначенному у нас: у руководителя из книги
             источником остаётся кадровый пакет -->
        <Column header="Действия" style="width: 190px">
          <template #body="{ data }">
            <Button v-if="!data.head_employee_id" label="Назначить" size="small" text
                    :data-testid="`org-unit-assign-${data.id}`" @click="openAssign(data)" />
            <Button v-if="data.head_source === 'manual'" label="Снять назначение" size="small" text
                    severity="danger" :data-testid="`org-unit-clear-${data.id}`"
                    @click="clearHead(data)" />
          </template>
        </Column>
      </AppTable>
      <OrgUnitHeadDialog v-model:visible="assignVisible" :unit="assignUnit" :units="units"
                         @changed="headAssigned" />
    </section>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitHeadDialog from './OrgUnitHeadDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import { computed, onMounted, ref } from 'vue'
import { ORG_UNIT_HEAD_SOURCE, adminApi, staffApi, type OrgUnit, type OrgUnitHeadSource } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useOrgUnits } from '../composables/useOrgUnits'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()
const { units, loading, reload } = useOrgUnits()

/** источник руководителя — что он означает и когда меняется */
const HEAD_TIP: Record<OrgUnitHeadSource, string> = {
  package: 'Указан в кадровой книге: колонка «Руководитель подразделения»',
  derived: 'Выведен из линейных руководителей сотрудников подразделения; пересчитывается каждым кадровым импортом',
  manual: 'Назначен у нас — исполнение обязанностей до прихода кадра. Снимется, когда кадровый пакет принесёт руководителя подразделения',
}
const sourceLabel = (source: OrgUnitHeadSource | null) =>
  source === null ? '' : ORG_UNIT_HEAD_SOURCE[source]
const headTip = (source: OrgUnitHeadSource | null) => source === null ? '' : HEAD_TIP[source]

type LevelRow = { pos: number; name: string; saved: string }
const levels = ref<string[]>([])
const levelRows = ref<LevelRow[]>([])
const saving = ref(false)
const newLevel = ref('')

onMounted(loadLevels)

async function loadLevels() {
  const all = await adminApi.settings()
  levels.value = [...(all.org_levels as string[])]
  levelRows.value = levels.value.map((name, pos) => ({ pos, name, saved: name }))
}

/** правка уровней — одна точка: общие настройки; отказ сервера показан глобально,
 *  черновик названий остаётся на месте */
async function save(next: string[]) {
  saving.value = true
  try {
    const all = await adminApi.putSettings({ org_levels: next })
    levels.value = [...(all.org_levels as string[])]
    levelRows.value = levels.value.map((name, pos) => ({ pos, name, saved: name }))
    await reload()
  } catch { /* ошибка уже показана (единый канал); названия остаются как были */ } finally {
    saving.value = false
  }
}

const names = () => levelRows.value.map((r) => r.name.trim())
const renamed = computed(() => levelRows.value.some((r) => r.name.trim() !== r.saved))

async function rename() { await save(names()) }

async function move(pos: number, step: number) {
  const target = pos + step
  if (target < 0 || target >= levelRows.value.length) return
  const next = names()
  ;[next[pos], next[target]] = [next[target]!, next[pos]!]
  await save(next)
}

async function add() {
  const name = newLevel.value.trim()
  if (name) await save([...levels.value, name])
  newLevel.value = ''
}

async function remove(pos: number) {
  const ok = await confirmDialog.ask({
    header: 'Удалить уровень?',
    message: `Уровень «${levelRows.value[pos]!.name.trim()}» — последний в списке, подразделений в нём нет. `
      + 'Следующая кадровая книга будет ждать на одну колонку уровней меньше.',
    okLabel: 'Удалить', danger: true,
  })
  if (ok === null) return
  await save(names().filter((_, i) => i !== pos))
}

// --- дерево: таблица по пути, отступ — глубина
const q = ref('')
const unitRows = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return [...units.value]
    .sort((a, b) => a.path.localeCompare(b.path, 'ru'))
    .filter((u) => !needle || u.name.toLowerCase().includes(needle)
      || u.path.toLowerCase().includes(needle))
})
const unitsAt = (level: number) => units.value.filter((u) => u.level === level).length
const levelName = (level: number) => levels.value[level - 1] || `уровень ${level}`

// --- руководитель подразделения: назначение у нас (окно выбора) и снятие (модалка)
const assignUnit = ref<OrgUnit | null>(null)
const assignVisible = ref(false)

function openAssign(u: OrgUnit) {
  assignUnit.value = u
  assignVisible.value = true
}

async function headAssigned(name: string) {
  await reload()
  toast.add({ severity: 'success', life: 5000, summary: 'Руководитель подразделения назначен',
    detail: `${name} — ${assignUnit.value?.path} · назначен у нас` })
}

async function clearHead(u: OrgUnit) {
  const ok = await confirmDialog.ask({
    header: 'Снять назначение?',
    message: `«${u.path}»: ${u.head_name} перестанет быть руководителем подразделения. `
      + 'Руководителя у подразделения не останется — он появится из кадровного пакета '
      + 'или нового назначения.',
    okLabel: 'Снять', danger: true,
  })
  if (ok === null) return
  try {
    await staffApi.setOrgUnitHead(u.id, null)
    await reload()
    toast.add({ severity: 'success', life: 5000, summary: 'Назначение снято',
      detail: `${u.path} — без руководителя` })
  } catch { /* ошибка уже показана (единый канал) */ }
}
</script>

<style scoped>
/* minmax(0, 1fr): секции с широкими таблицами сжимаются, таблица прокручивается
   внутри (AppTable на узком экране) — страница не распирается (adaptive-layout) */
.org-structure { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; }
.org-structure h2 { margin: 0 0 4px; font-size: 1.05rem; }
.org-note { margin: 0 0 10px; max-width: 900px; line-height: 1.45; }
.w100 { width: 100%; }
.add-level { display: flex; gap: 8px; margin-top: 10px; align-items: center; }
.acts { display: inline-flex; gap: 8px; }
.act { cursor: pointer; color: var(--p-text-muted-color, #64748b); }
.act:hover { color: var(--p-primary-color); }
.act.danger:hover { color: var(--p-red-500, #e11d48); }
.act-off { opacity: 0.3; pointer-events: none; }
.unit-name { display: inline-block; }
.unit-branch { margin-right: 4px; color: #94a3b8; }
.unit-head { display: inline-flex; align-items: center; gap: 6px; }
.unit-head :deep(.p-tag) { white-space: nowrap; }
</style>

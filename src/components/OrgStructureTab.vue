<template>
  <!-- Раздел «Подразделения» (change org-unit-heads): дерево подразделений — таблицей:
       отступ глубины, уровень, путь, число сотрудников (подразделения приносит кадровая
       книга; здесь только чтение). Руководитель — из книги, выведен из линейных
       руководителей или назначен у нас (ИО). Схема уровней — отдельный раздел
       «Схема оргструктуры» (один раздел — одна таблица, заказчик 20.12) -->
  <section class="journal" data-testid="org-units-section">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Подразделения</h2>
        <p class="muted small journal-note">
          Подразделения приходят из кадровой книги и строятся по пути (родитель → название);
          сотрудник привязывается к самому глубокому заполненному. Выбор подразделения в любом
          фильтре означает подразделение вместе со всеми вложенными.
        </p>
        <p class="muted small journal-note">
          Руководитель подразделения приходит из кадровой книги: колонка «Руководитель
          подразделения» или вывод по линейным руководителям сотрудников. Исполняющего
          обязанности до прихода кадра можно назначить здесь — назначение снимется, когда
          кадровый пакет принесёт руководителя.
        </p>
      </div>
    </div>
    <AppTable attention-exempt="справочник: подразделения оргструктуры — реестр, у строки нет «закрыто»"
              :value="unitRows" size="small" table-testid="org-units" :loading="loading"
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
                   v-tooltip.top="{ value: headTip(data.head_source), class: 'tip-wide' }" />
            </template>
            <span v-else class="muted">нет руководителя</span>
          </span>
        </template>
      </Column>
      <Column header="Уровень" sortable sort-field="level" style="width: 170px">
        <template #body="{ data }">
          <Tag :value="levelName(data.level)" severity="secondary"
               v-tooltip.top="levels.length ? undefined : 'Схема уровней — в разделе «Схема оргструктуры»'" />
        </template>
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
           источником остаётся кадровый пакет. Действия — значками (заказчик 20.12) -->
      <Column header="Действия" style="width: 110px" frozen align-frozen="right">
        <template #body="{ data }">
          <Button v-if="!data.head_employee_id" icon="pi pi-user-plus" text rounded size="small"
                  severity="success" aria-label="Назначить" v-tooltip.top="'Назначить руководителя (исполняющего обязанности)'"
                  :data-testid="`org-unit-assign-${data.id}`" @click="openAssign(data)" />
          <Button v-if="data.head_source === 'manual'" icon="pi pi-user-minus" text rounded size="small"
                  severity="danger" aria-label="Снять назначение" v-tooltip.top="'Снять назначение'"
                  :data-testid="`org-unit-clear-${data.id}`" @click="clearHead(data)" />
        </template>
      </Column>
    </AppTable>
    <OrgUnitHeadDialog v-model:visible="assignVisible" :unit="assignUnit" :units="units"
                       @changed="headAssigned" />
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitHeadDialog from './OrgUnitHeadDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ORG_UNIT_HEAD_SOURCE, staffApi, type OrgLevel, type OrgUnit, type OrgUnitHeadSource } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useOrgUnits } from '../composables/useOrgUnits'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()
const { units, loading, reload } = useOrgUnits()

/** источник руководителя — что он означает и когда меняется */
const HEAD_TIP: Record<OrgUnitHeadSource, string> = {
  package: 'Указан в кадровой книге: колонка «Руководитель подразделения»',
  derived: 'Выведен из линейных руководителей сотрудников подразделения\n\nПересчитывается каждым кадровым импортом',
  manual: 'Назначен у нас — исполнение обязанностей до прихода кадра\n\nСнимется, когда кадровый пакет принесёт руководителя подразделения',
}
const sourceLabel = (source: OrgUnitHeadSource | null) =>
  source === null ? '' : ORG_UNIT_HEAD_SOURCE[source]
const headTip = (source: OrgUnitHeadSource | null) => source === null ? '' : HEAD_TIP[source]

// --- названия уровней — из схемы («Схема оргструктуры»): уровень подразделения — его глубина
const levels = ref<OrgLevel[]>([])
function loadLevels() { staffApi.orgLevels().then((v) => { levels.value = v }).catch(() => undefined) }
// ошибка показана глобально (raise); колонка «Уровень» остаётся с номером уровня
// вкладки админки не перемонтируются: возврат в раздел перечитывает названия
// уровней — их могли переименовать в «Схеме оргструктуры»
const route = useRoute()
watch(() => route.path, (path) => {
  if (path === '/admin/org-structure') loadLevels()
}, { immediate: true })
const levelName = (level: number) => levels.value[level - 1]?.name ?? `уровень ${level}`

// --- дерево: таблица по пути, отступ — глубина
const q = ref('')
const unitRows = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return [...units.value]
    .sort((a, b) => a.path.localeCompare(b.path, 'ru'))
    .filter((u) => !needle || u.name.toLowerCase().includes(needle)
      || u.path.toLowerCase().includes(needle))
})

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
      + 'Руководителя у подразделения не останется — он появится из кадрового пакета '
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
.unit-name { display: inline-block; }
.unit-branch { margin-right: 4px; color: var(--t-text-faint); }
.unit-head { display: inline-flex; align-items: center; gap: 6px; }
.unit-head :deep(.p-tag) { white-space: nowrap; }
</style>

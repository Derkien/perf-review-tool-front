<template>
  <!-- Анкеты ассесментов — отдельный раздел (приёмка 23.12: «отдельно сотрудники,
       отдельно анкеты ассесментов»): обзор руководителя — подчинённые, админу — все.
       Фильтры — в блоке фильтров своей таблицы; состояние — перечислимое -->
  <div class="page">
    <div class="head">
      <h1 style="margin:0">Анкеты ассесментов</h1>
      <p class="muted lead">
        Активные сессии с полнотой сторон по этапам: что уже подтверждено и что осталось
        заполнить. Запуск новых — в разделе «Оценки».
      </p>
    </div>

    <AppTable :value="anketaRows" size="small" row-key="session_id" stripedRows scrollable
              table-testid="questionnaires" data-testid="questionnaires-table"
              attention="queue" :loading="loading"
              :empty-text="emptyText">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по ФИО" size="small"
                     class="w100" data-testid="staff-q" />
        </span>
        <Select v-model="group" :options="groups" placeholder="Специализация" size="small"
                show-clear class="f-field" data-testid="staff-group-filter" />
        <Select v-model="grade" :options="grades" placeholder="Грейд" size="small"
                show-clear class="f-field" data-testid="staff-grade-filter" />
        <!-- подразделение — дерево любой глубины; узел означает узел со всеми вложенными -->
        <OrgUnitTreeSelect v-model="unitId" size="small" class="f-field" testid="staff-unit-filter" />
        <Select v-model="anketaState" :options="anketaStateOptions" option-label="label"
                option-value="value" size="small" class="f-field" data-testid="anketa-state" />
      </template>
      <!-- сортировка по вложенным полям сотрудника и числу закрытых пунктов стороны -->
      <Column header="ФИО" sortable sort-field="employee.name">
        <template #body="{ data: r }">{{ r.employee.name }}</template>
      </Column>
      <Column header="Специализация" sortable sort-field="employee.functional_group">
        <template #body="{ data: r }">
          <Tag v-if="r.employee.functional_group" :value="groupLabel(r.employee.functional_group)"
               severity="secondary" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column header="Грейд" sortable sort-field="employee.grade">
        <template #body="{ data: r }">{{ r.employee.grade || '—' }}</template>
      </Column>
      <Column header="Подразделение" sortable sort-field="employee.org_unit">
        <template #body="{ data: r }">{{ r.employee.org_unit || '—' }}</template>
      </Column>
      <Column header="Ассесмент" sortable sort-field="session_id">
        <template #body="{ data: r }">
          <b>#{{ r.session_id }}</b> · {{ goalLabel(r.goal) }} · до {{ r.deadline }}
          <Tag :value="r.status === 'pending_approval' ? 'на утверждении' : 'в работе'"
               :severity="r.status === 'pending_approval' ? 'warn' : 'info'" class="tag-gap" />
        </template>
      </Column>
      <Column header="Самооценка" sortable sort-field="self_covered">
        <template #body="{ data: r }">
          <AnketaSideCell :side="r.sides.find((x: any) => x.role === 'self')" />
        </template>
      </Column>
      <Column v-for="t in anketaTypes" :key="t" :header="`Оценка · ${t}`"
              sortable :sort-field="`covered_${t}`">
        <template #body="{ data: r }">
          <AnketaSideCell :side="r.sides.find((x: any) => x.role === 'manager' && x.type_code === t)" />
        </template>
      </Column>
      <Column header="Действия" style="width: 70px">
        <template #body="{ data: r }">
          <Button icon="pi pi-arrow-up-left" text rounded severity="secondary"
                  v-tooltip="'К блоку сессии сотрудника'" aria-label="К блоку сессии сотрудника"
                  @click="router.push(`/staff/${r.employee.id}/comp`)" />
        </template>
      </Column>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, type FunctionalComponent } from 'vue'
import { useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import { competenciesApi } from '../api/endpoints'
import type { QuestionnaireRow } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { orgSubtreeNames, useOrgUnits } from '../composables/useOrgUnits'
import { usePageLabel } from '../composables/usePageLabel'
import { useSessionGoals } from '../composables/useSessionGoals'

const router = useRouter()
const auth = useAuth()
const pageLabel = usePageLabel()
const loading = ref(false)

const q = ref('')
const group = ref<string | null>(null)
const grade = ref<string | null>(null)
const unitId = ref<number | null>(null)
const groups = ['backend', 'frontend', 'qa', 'ios', 'android', 'devops', 'management', 'other']
const grades = ['Стажёр', 'Младший', 'Основной 1', 'Основной 2', 'Старший 1', 'Старший 2', 'Ведущий 1', 'Ведущий 2', 'Ключевой 1', 'Ключевой 2']

const groupLabels: Record<string, string> = {
  backend: 'бэкенд', frontend: 'фронтенд', qa: 'QA', ios: 'iOS', android: 'Android',
  devops: 'DevOps', management: 'менеджмент', other: 'другое',
}
function groupLabel(g: string): string { return groupLabels[g] || g }

const anketas = ref<QuestionnaireRow[]>([])
// Т12: старт «Требует действий» — сессии в работе (канон «Требует действий»);
// «На утверждении» и «Все состояния» — выбором
const anketaState = ref<'todo' | 'approval' | 'all'>('todo')
const anketaStateOptions = [
  { label: 'Требует действий', value: 'todo' },
  { label: 'На утверждении', value: 'approval' },
  { label: 'Все состояния', value: 'all' },
]
/** пустое состояние (К5) называет, откуда анкеты берутся и где остальные */
const emptyText = computed(() => anketaState.value === 'approval'
  ? 'Анкет на утверждении нет — анкета появляется у сотрудника с запущенным ассесментом'
  : anketaState.value === 'todo'
    ? 'Анкет, требующих действий, нет — заполненные ждут на «На утверждении»'
    : 'Активных анкет нет — анкета появляется у сотрудника с запущенным ассесментом')
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel, ensure: loadGoals } = useSessionGoals()
void loadGoals()
/** колонки типов оценок — по данным (hard, soft, … в порядке появления) */
const anketaTypes = computed(() => {
  const out: string[] = []
  for (const r of anketas.value) {
    for (const sd of r.sides) {
      if (sd.role === 'manager' && sd.type_code && !out.includes(sd.type_code)) out.push(sd.type_code)
    }
  }
  return out
})
/** анкеты приходят без id подразделения — выбранный узел действует по названиям
 *  поддерева (строка любой командой внутри него) */
const { units } = useOrgUnits()
const unitNames = computed(() => orgSubtreeNames(units.value, unitId.value))
const anketaRows = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return anketas.value.filter((r) => {
    if (needle && !r.employee.name.toLowerCase().includes(needle)) return false
    if (group.value && r.employee.functional_group !== group.value) return false
    if (grade.value && r.employee.grade !== grade.value) return false
    if (unitNames.value && !unitNames.value.has(r.employee.org_unit || '')) return false
    if (anketaState.value === 'todo' && r.status !== 'open') return false
    if (anketaState.value === 'approval' && r.status !== 'pending_approval') return false
    return true
  // поля для сортировки сторон («N из M» — по закрытым пунктам; нет стороны — вперёд)
  }).map((r) => ({
    ...r,
    self_covered: sideCovered(r.sides.find((x) => x.role === 'self')),
    ...Object.fromEntries(r.sides
      .filter((x) => x.role === 'manager' && x.type_code)
      .map((x) => [`covered_${x.type_code}`, sideCovered(x)])),
  }))
})
type SideState = QuestionnaireRow['sides'][number]
function sideCovered(sd?: SideState): number { return sd ? sd.covered : -1 }
/** сторона анкеты: «Подтверждена» либо «N из M» (ноль — подсвечен) и «возвращена» */
const AnketaSideCell: FunctionalComponent<{ side?: SideState }> = (props) => {
  const sd = props.side
  if (!sd) return h('span', { class: 'muted' }, '—')
  if (sd.status === 'submitted') return h(Tag, { value: 'Подтверждена', severity: 'success' })
  return h('span', { class: sd.covered ? '' : 'side-empty', 'data-testid': 'anketa-progress' }, [
    `${sd.covered} из ${sd.total}`,
    sd.returned ? h('span', { class: 'muted side-note' }, ' · возвращена') : null,
  ])
}

/** обзор руководителя: подчинённые, админу — все; рядовому сотруднику анкет не
 *  бывает — пустое состояние называет, откуда они берутся */
const canSeeQuestionnaires = computed(() =>
  !!auth.me?.has_subordinates || auth.can('ROLE_U_COMPETENCY_REASSESSMENT'))

onMounted(async () => {
  pageLabel.set('Анкеты ассесментов')
  if (!canSeeQuestionnaires.value) return
  loading.value = true
  try {
    anketas.value = await competenciesApi.questionnaires()
  } catch {
    anketas.value = [] // raise уже показал ошибку
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.head { margin-bottom: 10px; }
.side-empty { color: var(--t-warn); font-weight: 600; }
.side-note { font-weight: 400; }
.tag-gap { margin-left: 6px; }
.muted { color: var(--t-text-subtle); }
.lead { font-size: 0.95rem; margin: 4px 0 0; }
</style>

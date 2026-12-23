<template>
  <div>
    <Card style="max-width: 760px">
      <template #content>
        <BandBar :band="card.sensitive?.band" :market="card.sensitive?.market"
                 :vs-market="card.sensitive?.vs_market"
                 :position="card.sensitive?.band_position"
                 :salary="card.sensitive?.salary || 0"
                 :premium-pct="card.sensitive?.premium_pct || 0"
                 :bonus="card.quarterly_bonus || 0"
                 :salary-total="card.sensitive?.salary_total || 0"
                 :advice="card.sensitive?.band_advice" />
      </template>
    </Card>
    <Card style="margin-top: 12px; max-width: 760px">
      <template #title>История изменений</template>
      <template #content>
        <!-- фильтры в блоке таблицы (Т2): Грейд и Источник — выбором, Основание —
             поиск; Дата — запись истории (без осмысленной плашки), Оклад/Премия — числа -->
        <AppTable v-if="salaryHistory.length" attention-exempt="журнал: история изменений грейда и оклада сотрудника — записи читают, по ним не работают"
                  :value="filteredHistory" size="small">
          <template #filters>
            <Select v-if="gradeOptions.length" v-model="fGrade" :options="gradeOptions" show-clear
                    placeholder="Грейд" size="small" class="f-field" data-testid="pay-grade-filter" />
            <Select v-if="sourceOptions.length" v-model="fSource" :options="sourceOptions" show-clear
                    placeholder="Источник" size="small" class="f-field" data-testid="pay-source-filter" />
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="fReason" placeholder="Поиск: основание" size="small" class="w100"
                         data-testid="pay-reason-filter" />
            </span>
          </template>
          <Column field="date" header="Дата" sortable />
          <Column field="salary" header="Оклад" sortable>
            <template #body="{ data: h }">{{ h.salary.toLocaleString('ru') }} ₽</template>
          </Column>
          <Column header="Премия" sortable sort-field="premium_pct">
            <template #body="{ data: h }">{{ Math.round(h.premium_pct * 100) }}%</template>
          </Column>
          <Column field="grade" header="Грейд" sortable />
          <Column field="reason" header="Основание" sortable />
          <Column field="source" header="Источник" sortable />
        </AppTable>
        <p v-else class="muted">истории пока нет</p>
      </template>
    </Card>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref } from 'vue'
import Card from 'primevue/card'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import BandBar from './BandBar.vue'
import { staffApi } from '../api/endpoints'

const props = defineProps<{ card: any }>()
const salaryHistory = ref<{ date: string; salary: number; premium_pct: number
  grade: string | null; reason: string; source: string }[]>([])

// --- фильтры таблицы (Т2, клиентские): Грейд и Источник — выбором из имеющихся,
//     Основание — поиск по тексту ---
const fGrade = ref<string | null>(null)
const fSource = ref<string | null>(null)
const fReason = ref('')
const uniqSorted = (values: (string | null)[]): string[] =>
  [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'ru'))
const gradeOptions = computed(() => uniqSorted(salaryHistory.value.map((h) => h.grade)))
const sourceOptions = computed(() => uniqSorted(salaryHistory.value.map((h) => h.source)))
const filteredHistory = computed(() => {
  const s = fReason.value.trim().toLowerCase()
  return salaryHistory.value.filter((h) =>
    (!fGrade.value || h.grade === fGrade.value)
    && (!fSource.value || h.source === fSource.value)
    && (!s || h.reason.toLowerCase().includes(s)))
})

onMounted(async () => {
  try {
    // загрузка истории — право на неё уже проверено бэком; ошибка = нет доступа
    salaryHistory.value = await staffApi.salaryHistory(String(props.card.id))
  } catch { salaryHistory.value = [] }
})
</script>

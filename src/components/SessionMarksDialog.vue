<template>
  <!-- Просмотр отметок сессии администратором: только чтение, системные
       отметки помечены «по норме грейда» -->
  <Dialog v-model:visible="visible" modal :header="`Отметки сессии #${sessionId}`"
          style="width: 640px" data-testid="session-marks-dialog">
    <div v-if="loading" class="muted small" data-testid="marks-loading">Загрузка отметок…</div>
    <div v-else-if="failed" class="muted small" data-testid="marks-error">
      Отметки не загрузились — закройте окно и откройте снова.
    </div>
    <template v-else>
      <p class="muted small" style="margin: 0 0 6px">Только просмотр</p>
      <!-- фильтры в блоке таблицы (Т2): Пункт — текст, поиск; Тип — выбором;
           Самооценка/Руководитель — составные, без фильтра -->
      <AppTable attention-exempt="состав: отметки пунктов одной сессии в окне — просмотр состава сессии, только чтение"
                :value="filteredMarks" size="small" table-testid="session-marks"
                empty-text="Отметок нет">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="fItem" placeholder="Поиск по пункту" size="small" class="w100"
                       data-testid="session-marks-q" />
          </span>
          <Select v-if="typeOptions.length" v-model="fType" :options="typeOptions" show-clear
                  placeholder="Тип" size="small" class="f-field" data-testid="session-marks-type-filter" />
        </template>
        <Column header="Пункт">
          <template #body="{ data: r }">{{ r.item }}</template>
        </Column>
        <Column header="Тип">
          <template #body="{ data: r }"><Tag :value="r.type_code" severity="secondary" /></template>
        </Column>
        <Column header="Самооценка">
          <template #body="{ data: r }">
            <template v-if="r.self">{{ r.self.level }}
              <Tag v-if="r.self.system" value="по норме грейда" severity="warn" data-testid="sys-mark" />
              <span v-if="r.self.corrected" class="muted small corrected-note">
                {{ correctionNote(r.self.corrected, ' администратором') }}
              </span>
            </template>
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <Column header="Руководитель">
          <template #body="{ data: r }">
            <template v-if="r.manager">{{ r.manager.level }}
              <Tag v-if="r.manager.system" value="по норме грейда" severity="warn" data-testid="sys-mark" />
              <span v-if="r.manager.corrected" class="muted small corrected-note">
                {{ correctionNote(r.manager.corrected, ' администратором') }}
              </span>
            </template>
            <span v-else class="muted">—</span>
          </template>
        </Column>
      </AppTable>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import AppTable from './AppTable.vue'
import { adminSessionsApi, type AdminSessionMarks } from '../api/endpoints'
import { correctionNote } from '../domain/correction'

const props = defineProps<{ sessionId: number }>()
const visible = defineModel<boolean>('visible', { default: false })

const loading = ref(false)
const failed = ref(false)
const marks = ref<AdminSessionMarks | null>(null)

// --- фильтры (Т2, клиентские): поиск по пункту, тип — выбором из имеющихся ---
const fItem = ref('')
const fType = ref<string | null>(null)
const typeOptions = computed(() =>
  [...new Set((marks.value?.items || []).map((r) => r.type_code))].sort())
const filteredMarks = computed(() => {
  const rows = marks.value?.items || []
  const s = fItem.value.trim().toLowerCase()
  return rows.filter((r) =>
    (!fType.value || r.type_code === fType.value)
    && (!s || r.item.toLowerCase().includes(s)))
})

watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия, загрузка вместо «Нет данных»; отказ — состояние окна,
  // а не «Отметок нет» (ошибку уже показал raise)
  marks.value = null
  failed.value = false
  loading.value = true
  adminSessionsApi.marks(props.sessionId)
    .then((m) => { marks.value = m })
    .catch(() => { failed.value = true })
    .finally(() => { loading.value = false })
})
</script>

<style scoped>
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
.corrected-note { display: block; }
</style>

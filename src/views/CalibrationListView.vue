<template>
  <div class="page">
    <!-- форма создания сессии — отдельно от блока фильтров таблицы -->
    <div class="head-row">
      <h1 style="margin:0">Калибровочные сессии</h1>
      <div class="head-actions">
        <Select v-model="group" :options="groups" placeholder="Функц. группа" size="small" />
        <Select v-model="hostId" :options="users" option-label="full_name" option-value="id"
                placeholder="Ведущий" size="small" filter />
        <Button label="Создать сессию" :loading="busy" @click="create" />
        <Button icon="pi pi-sparkles" text rounded severity="secondary" aria-label="AI-пакет"
              v-tooltip.top="'Выгрузить AI-пакет цикла в Excel'" :disabled="!cycleId" @click="exportAi" />
        <FileUpload mode="basic" custom-upload choose-label="Импорт AI-ответов" @select="importAi" />
      </div>
    </div>
    <!-- строка — не кнопка: открытие сессии иконкой в «Действиях» (02-TABLES) -->
    <AppTable :value="sessions" size="small" row-key="id" table-testid="calibration"
              data-testid="calibration-table" striped-rows>
      <template #filters>
        <Select v-model="cycleId" :options="cycles" option-label="name" option-value="id"
                placeholder="Цикл" size="small" show-clear class="f-field"
                data-testid="calibration-cycle-filter" @change="loadSessions" />
      </template>
      <Column field="title" header="Сессия" sortable />
      <Column field="group" header="Группа" sortable />
      <Column field="status" header="Статус" sortable>
        <template #body="{ data: s }">
          <Tag :value="({ voting: 'голосование', finalizing: 'финализация', closed: 'закрыта' } as Record<string,string>)[s.status] || s.status" />
        </template>
      </Column>
      <!-- «N / M» — по числу финализированных пунктов -->
      <Column header="Прогресс" sortable sort-field="items_final">
        <template #body="{ data: s }">{{ s.items_final }} / {{ s.items_total }}</template>
      </Column>
      <Column field="host" header="Ведущий" sortable />
      <Column header="Действия" style="width: 52px" frozen align-frozen="right">
        <template #body="{ data: s }">
          <Button icon="pi pi-eye" text rounded size="small" aria-label="Открыть"
                  v-tooltip.top="'Открыть карточку сессии'"
                  :data-testid="`calibration-open-${s.id}`"
                  @click="router.push(`/calibration/${s.id}`)" />
        </template>
      </Column>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import FileUpload from 'primevue/fileupload'
import Tag from 'primevue/tag'
import { adminApi, calibrationApi, reviewsApi } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

const auth = useAuth()
const toast = useToast()
const router = useRouter()
const sessions = ref<any[]>([])
const cycles = ref<any[]>([])
const users = ref<any[]>([])
const cycleId = ref<number | null>(null)
const group = ref('backend')
const groups = ['backend', 'frontend', 'qa', 'ios', 'android', 'devops', 'management', 'other']
const hostId = ref<number | null>(null)
const busy = ref(false)

onMounted(async () => {
  cycles.value = await reviewsApi.cycles()
  cycleId.value = cycles.value.find((c: any) => !['closed', 'imported'].includes(c.stage))?.id || null
  await loadSessions()
  if (auth.can('ROLE_R_USERS')) {
    users.value = await adminApi.users()
  }
})

async function loadSessions() {
  sessions.value = await calibrationApi.sessions(cycleId.value || undefined)
}

async function create() {
  if (!cycleId.value || !hostId.value) {
    toast.add({  severity: 'warn', summary: 'Выберите цикл и ведущего', life: 6000 })
    return
  }
  busy.value = true
  try {
    await calibrationApi.createSession({
      cycle_id: cycleId.value, group: group.value, host_user_id: hostId.value, participant_ids: [],
    })
    await loadSessions()
    toast.add({  severity: 'success', summary: 'Сессия создана', life: 4000 })
  } catch (e) {
    toast.add({  severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

async function exportAi() {
  if (!cycleId.value) return
  downloadBlob(await calibrationApi.aiExport(cycleId.value), `ai-pack-cycle${cycleId.value}.xlsx`)
}

async function importAi(ev: any) {
  const file = ev.files[0]
  try {
    const r = await calibrationApi.aiImport(file)
    const conflicts = (r.conflicts as unknown[])?.length || 0
    toast.add({  severity: conflicts ? 'warn' : 'success',
      summary: `AI-ответы: ${r.imported} импортировано, конфликтов ${conflicts}`, life: 4000 })
  } catch (e) {
    toast.add({  severity: 'error', summary: 'Ошибка импорта', detail: errMsg(e), life: 8000 })
  }
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
.head-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
</style>

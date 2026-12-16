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
      <AppTable :value="marks?.items || []" size="small" table-testid="session-marks"
                empty-text="Отметок нет">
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
                исправлено администратором · было «{{ r.self.corrected.from ?? '—' }}» ·
                {{ r.self.corrected.reason }}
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
                исправлено администратором · было «{{ r.manager.corrected.from ?? '—' }}» ·
                {{ r.manager.corrected.reason }}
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
import { ref, watch } from 'vue'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Tag from 'primevue/tag'
import AppTable from './AppTable.vue'
import { adminSessionsApi, type AdminSessionMarks } from '../api/endpoints'

const props = defineProps<{ sessionId: number }>()
const visible = defineModel<boolean>('visible', { default: false })

const loading = ref(false)
const failed = ref(false)
const marks = ref<AdminSessionMarks | null>(null)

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
.muted { color: #64748b; }
.corrected-note { display: block; }
</style>

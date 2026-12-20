<template>
  <!-- Карточка должности (/admin/positions/:id, change position-dictionaries): название
       и счётчики опоры (сотрудники, ставки), ставки должности (должность × грейд ×
       специальность × уровень АМТ) с вилкой и премией. У пары должность × грейд может
       быть несколько ставок — вилку сотрудника даёт первая по порядку (специальность,
       уровень АМТ, порядок считает сервер) — она помечена тегом. Переименование и
       удаление — в шапке -->
  <div class="position-card" data-testid="position-card">
    <!-- стрелка с подписью (openspec ui-rules-guard): возврат называет место, куда ведёт -->
    <Button icon="pi pi-arrow-left" label="К должностям" text rounded size="small"
            aria-label="К должностям" v-tooltip.top="'К должностям'"
            data-testid="position-back" @click="back" />
    <p v-if="loading" class="muted small">Должность загружается…</p>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="position-card-error">
      Должность #{{ positionId }} не загрузилась.
    </Message>
    <Message v-else-if="!position" severity="info" :closable="false" data-testid="position-not-found">
      Должность #{{ positionId }} не найдена — возможно, она удалена.
    </Message>
    <template v-else>
      <h2 style="margin:0" data-testid="position-card-title">{{ position.name }}</h2>
      <p class="muted small" data-testid="position-card-meta">
        Сотрудников: {{ position.employees }} · Ставок: {{ position.rates }}
      </p>
      <div v-if="auth.can('ROLE_C_IMPORT')" class="card-actions">
        <Button icon="pi pi-pencil" label="Переименовать" text size="small" severity="secondary"
                aria-label="Переименовать" v-tooltip.top="'Переименовать'"
                data-testid="position-card-rename" @click="rename" />
        <Button icon="pi pi-trash" label="Удалить" text size="small" severity="danger"
                aria-label="Удалить" v-tooltip.top="'Удалить'"
                data-testid="position-card-remove" @click="remove" />
      </div>

      <section class="journal bands">
        <div class="journal-head">
          <div>
            <h3 class="journal-title">Ставки должности</h3>
            <p class="muted small journal-note">
              <i class="pi pi-info-circle" style="font-size:.9em; margin-right:4px" />
              У пары должность × грейд может быть несколько ставок — по специальности или
              уровню АМТ. Вилку сотрудника даёт первая по порядку (специальность, уровень
              АМТ) — она помечена «Вилка сотрудника».
            </p>
          </div>
          <Button v-if="auth.can('ROLE_C_IMPORT')" icon="pi pi-plus" label="Добавить ставку"
                  size="small" aria-label="Добавить ставку" v-tooltip.top="'Добавить ставку'"
                  data-testid="band-add" @click="openCreate" />
        </div>
        <AppTable :value="bands" size="small" row-key="id" :loading="bandsLoading" :rows="50"
                  table-testid="position-bands" empty-text="Ставок у должности нет — добавьте первую">
          <Column field="grade" header="Грейд" sortable style="min-width: 140px" />
          <Column field="spec" header="Специальность" sortable style="min-width: 150px">
            <template #body="{ data: b }">{{ b.spec || '—' }}</template>
          </Column>
          <Column field="spec_kind" header="Вид" style="width: 180px">
            <template #body="{ data: b }">
              <Tag :value="SPEC_KIND_LABEL[b.spec_kind as SpecKind] || b.spec_kind"
                   :severity="SPEC_KIND_SEVERITY[b.spec_kind as SpecKind] || 'secondary'" />
            </template>
          </Column>
          <Column field="amt_code" header="Код АМТ" sortable style="width: 110px" />
          <Column field="amt_grade" header="Грейд АМТ" sortable style="width: 120px" />
          <Column field="qualification" header="Квалификация" style="min-width: 140px">
            <template #body="{ data: b }">{{ b.qualification || '—' }}</template>
          </Column>
          <Column header="Вилка" style="min-width: 220px">
            <template #body="{ data: b }">
              <span class="range" :data-testid="`band-range-${b.id}`">
                {{ fmt(b.min_rub) }} – {{ fmt(b.avg_rub) }} – {{ fmt(b.max_rub) }}
              </span>
            </template>
          </Column>
          <Column field="bonus_pct" header="Премия %" sortable style="width: 110px">
            <template #body="{ data: b }">{{ b.bonus_pct == null ? '—' : `${b.bonus_pct}%` }}</template>
          </Column>
          <Column field="effective_from" header="Действует с" sortable style="width: 130px">
            <template #body="{ data: b }">{{ dmy(b.effective_from) }}</template>
          </Column>
          <Column header="Вилка сотрудника" style="width: 160px">
            <template #body="{ data: b }">
              <Tag v-if="b.in_use" value="Вилка сотрудника" severity="success"
                   v-tooltip.top="'Эту вилку получают сотрудники должности этого грейда'"
                   :data-testid="`band-in-use-${b.id}`" />
              <span v-else class="muted">—</span>
            </template>
          </Column>
          <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 96px">
            <template #body="{ data: b }">
              <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                      aria-label="Изменить" v-tooltip.top="'Изменить ставку'"
                      :data-testid="`band-edit-${b.id}`" @click="openEdit(b)" />
              <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                      aria-label="Удалить" v-tooltip.top="'Удалить ставку'"
                      :data-testid="`band-remove-${b.id}`" @click="removeBand(b)" />
            </template>
          </Column>
        </AppTable>
      </section>

      <BandDialog v-model:visible="bandDialogVisible" :position-name="position.name"
                  :band="editedBand" @saved="loadBands" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import BandDialog from './BandDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { amtApi, positionsApi, type AmtBandOut, type PositionOut } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useBack } from '../composables/useBack'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

type SpecKind = AmtBandOut['spec_kind']
/** вид ставки словами (design: приставка специальности из файла) */
const SPEC_KIND_LABEL: Record<string, string> = {
  specialist: 'специалист', flead: 'функц. руководитель', lead: 'руководитель направления',
}
const SPEC_KIND_SEVERITY: Record<string, string> = {
  specialist: 'secondary', flead: 'info', lead: 'warn',
}

const props = defineProps<{ positionId: number }>()

const router = useRouter()
const auth = useAuth()
const { ask } = useAppConfirm()
const toast = useToast()
/** «откуда ушёл — туда и пришёл»: из списка — назад по истории, иначе — к списку */
const back = useBack('/admin/positions')

const position = ref<PositionOut | null>(null)
const loading = ref(false)
const failed = ref(false)
const bands = ref<AmtBandOut[]>([])
const bandsLoading = ref(false)

const bandDialogVisible = ref(false)
const editedBand = ref<AmtBandOut | null>(null)

function fmt(v: number): string {
  return Math.round(v).toLocaleString('ru-RU')
}

/** 'YYYY-MM-DD' → 'дд.мм.гггг' (дата из API — строка дня, без часовых поясов) */
function dmy(iso: string): string {
  return iso ? iso.split('-').reverse().join('.') : '—'
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    const all = await positionsApi.list()
    position.value = all.find((p) => p.id === props.positionId) ?? null
    if (position.value) await loadBands()
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

/** ставки — по имени должности (их держит справочник АМТ) */
async function loadBands() {
  if (!position.value) return
  bandsLoading.value = true
  try {
    bands.value = await amtApi.bands(position.value.name)
  } catch {
    bands.value = [] // ошибка показана глобальным каналом
  } finally {
    bandsLoading.value = false
  }
}

async function rename() {
  const p = position.value
  if (!p) return
  const name = await ask({
    header: 'Переименовать должность?',
    inputLabel: 'Название должности',
    inputValue: p.name,
    okLabel: 'Переименовать',
  })
  if (name === null) return
  const value = name.trim()
  if (!value || value === p.name) return
  try {
    await positionsApi.rename(p.id, value)
    toast.add({ severity: 'success', life: 4000, summary: 'Должность переименована', detail: value })
    await load()
  } catch { /* ошибка показана глобальным каналом */ }
}

async function remove() {
  const p = position.value
  if (!p) return
  const ok = await ask({
    header: 'Удалить должность?',
    message: `Должность «${p.name}»: на неё ссылаются ${p.employees} сотрудников `
      + `и ${p.rates} ставок. Пока есть ссылки, сервер удаление отклонит.`,
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await positionsApi.remove(p.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Должность удалена', detail: p.name })
    void router.push('/admin/positions')
  } catch { /* ошибка показана глобальным каналом */ }
}

function openCreate() {
  editedBand.value = null
  bandDialogVisible.value = true
}

function openEdit(b: AmtBandOut) {
  editedBand.value = b
  bandDialogVisible.value = true
}

async function removeBand(b: AmtBandOut) {
  const ok = await ask({
    header: 'Удалить ставку?',
    message: `Ставка «${b.grade}»${b.spec ? ` (${b.spec})` : ''} должности «${b.position_name}»: `
      + 'вилка и премия будут удалены. Действие необратимо.',
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await amtApi.removeBand(b.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Ставка удалена', detail: b.grade })
    await loadBands()
  } catch { /* ошибка показана глобальным каналом */ }
}

onMounted(load)
</script>

<style scoped>
.position-card { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.position-card h2 { font-size: 1.3rem; }
.card-actions { display: flex; gap: 6px; }
.bands { width: 100%; }
.bands .journal-head { align-items: flex-end; }
.range { font-variant-numeric: tabular-nums; white-space: nowrap; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

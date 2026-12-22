<template>
  <!-- Страница пакета (change external-hr-events, Н.3 «что это, где я, что
       делать дальше»): черновик — мастер с первой незавершённой ступени, применённый
       пакет — ступень «Результат». Meta называет файл, тип импорта и ступень; кнопки
       закрытия нет — возврат по хлебным крошкам. Читателю аудита (без права импорта) —
       карточка применённого пакета: мета, сводка, события и журнал с аудитом -->
  <div class="page">
    <div class="head">
      <h1 data-testid="import-draft-title">
        {{ draft && draft.status !== 'draft' ? 'Пакет' : 'Черновик' }} #{{ id }}
      </h1>
      <p v-if="draft" class="muted small" data-testid="import-draft-meta">
        Файл «{{ draft.filename || 'без имени' }}» · тип импорта «{{ directionTitle }}» ·
        {{ importWhen(draft.created_at) }} · загрузил {{ draft.author_email || '—' }}
        <template v-if="draft.month"> · месяц {{ draft.month }}</template>
        <template v-if="draft.replace_of"> · заменил черновик #{{ draft.replace_of }}</template>
        <template v-if="draft.applied_at"> · применён {{ importWhen(draft.applied_at) }}</template>
      </p>
      <p v-if="draft && wizardStepLabel" class="muted small" data-testid="import-draft-step">
        Ступень {{ wizardStepLabel }}.
      </p>
      <!-- подпись «где я» заканчивается здесь: ступени мастера видны ниже -->
    </div>
    <ImportWizard v-if="draft && canWork" :key="draft.id" :draft="draft"
                  @changed="onChanged" @removed="onRemoved" @replace="replaceDraft" />
    <!-- читатель аудита: применённый пакет без содержимого файла — итог и журнал с аудитом -->
    <template v-else-if="draft">
      <Message v-if="draft.status === 'failed'" severity="error" :closable="false" data-testid="import-failed-audit">
        Применение не удалось: {{ draft.fail_reason }}.
      </Message>
      <Message v-else-if="draft.summary" severity="secondary" :closable="false" data-testid="import-summary-audit">
        Итог: {{ draft.summary }}
      </Message>
      <HrEventsBlock v-if="draft.hr_events?.events?.length" :events="draft.hr_events.events"
                     :pending="pendingCount" applied testid="hr-audit" />
      <ImportBatchTracking v-if="canSeeJournal" :batch-id="draft.id" />
      <Message v-else severity="info" :closable="false">
        Журнал переходов и аудит пакета — с правом чтения аудита.
      </Message>
    </template>
    <!-- файл, совпавший с активными версиями, черновик не заменяет (приказ 22.12) -->
    <ImportIdenticalDialog v-model:visible="identicalVisible" :pairs="identicalPairs" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HrEventsBlock from '../components/HrEventsBlock.vue'
import ImportBatchTracking from '../components/ImportBatchTracking.vue'
import ImportIdenticalDialog from '../components/ImportIdenticalDialog.vue'
import ImportWizard from '../components/ImportWizard.vue'
import { importsApi, type SchemaDiffPair } from '../api/endpoints'
import { importWhen, IMPORT_STEPS, type ImportDraft } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
/** работа с пакетом (мастер) — право импорта; схемы матриц — ещё и право матриц */
const canWork = computed(() => {
  const t = draft.value?.type
  return auth.can('ROLE_C_IMPORT') || (!!t && ['competency-schema', 'competency'].includes(t)
    && auth.can('ROLE_U_COMPETENCY_MATRIX'))
})
const canSeeJournal = computed(() => auth.can('ROLE_R_AUDIT'))
const pendingCount = computed(() => draft.value?.hr_events?.pending ?? 0)

/** подпись страницы для крошек каркаса («Perf Review › Импорт данных › <тип импорта> ›
 *  Черновик #N»); отдельной кнопки закрытия у страницы нет */
const pageLabel = usePageLabel()

// тип и номер — параметры пути: переход между пакетами реиспользует компонент — читаем
// по адресу, память «роутер не перемонтирует»
const type = computed(() => String(route.params.type || ''))
const id = computed(() => Number(route.params.id))
const home = computed(() => `/imports/${type.value}`)
const directionTitle = computed(() => importTypeLabel(type.value))

const draft = ref<ImportDraft | null>(null)

/** «где я»: ступень мастера — номер и название по актуальным ступеням типа импорта
 *  (у схем ступени «Настройки» нет); аудитор читает карточку без ступеней */
const wizardStepLabel = computed(() => {
  if (!draft.value || !canWork.value || draft.value.status !== 'draft') return ''
  const withSettings = ['staff', 'history'].includes(draft.value.type)
  const steps = IMPORT_STEPS.filter((s) => s.key !== 'settings' || withSettings)
  const n = steps.findIndex((s) => s.key === draft.value?.step)
  return n < 0 ? '' : `${n + 1} из ${steps.length}: «${steps[n]!.label}»`
})

/** панель снимается до чтения: мёртвая ссылка (пакет удалён) не показывает прежний пакет —
 *  причину называет единый канал ошибок; ответ показывается только если адрес не ушёл */
watch([id, type], () => { void load() }, { immediate: true })

async function load() {
  if (!Number.isInteger(id.value) || id.value <= 0) return
  draft.value = null
  // подпись — сразу по адресу (крошки не пустуют), после загрузки — по статусу пакета
  pageLabel.set(`Черновик #${id.value}`)
  const loaded = await importsApi.get(id.value)
  if (id.value !== Number(route.params.id) || type.value !== String(route.params.type || '')) return
  draft.value = loaded
  name(loaded)
}

/** название страницы: черновик — работа, применённый и закрытые — пакет */
function name(d: ImportDraft) {
  pageLabel.set(`${d.status === 'draft' ? 'Черновик' : 'Пакет'} #${d.id}`)
}

/** пакет изменён (перепроверен, подтверждены настройки, применён, отказ): ответ действия
 *  уже несёт пакет — без лишнего чтения */
function onChanged(updated?: ImportDraft) {
  if (updated) {
    draft.value = updated
    name(updated)
  } else void load()
}

/** черновик удалён — работа продолжается в списке раздела; заменой записи истории:
 *  «назад» из списка не возвращает на удалённый пакет */
function onRemoved() {
  void router.replace(home.value)
}

/** исправленный файл — замена черновика (или пересборка истёкшего): новый пакет открывается
 *  заменой записи истории — «назад» из него ведёт к списку раздела, а не к удалённому.
 *  Файл схем, совпавший с активными версиями (приказ 22.12), черновик не заменяет —
 *  прежний остаётся как был, экран «менять нечего» объясняет, что продолжать нечем */
const identicalVisible = ref(false)
const identicalPairs = ref<SchemaDiffPair[]>([])
async function replaceDraft(file: File) {
  const d = draft.value
  if (!d) return
  const params: { month?: string; replace_of: number } = { replace_of: d.id }
  if (d.month) params.month = d.month
  const r = await importsApi.preview(d.type, file, params)
  if (r.identical) {
    identicalPairs.value = (r.pairs as SchemaDiffPair[]) ?? []
    identicalVisible.value = true
    return
  }
  void router.replace(`/imports/${d.type}/${r.batch_id}`)
}
</script>

<style scoped>
.head { margin-bottom: 6px; }
.head h1 { margin: 6px 0 2px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

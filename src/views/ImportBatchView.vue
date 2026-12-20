<template>
  <!-- Страница пакета направления (change external-hr-events, доработка 20.12): черновик —
       мастер с первой незавершённой ступени, применённый пакет — ступень «Результат».
       Кнопки закрытия нет — возврат по хлебным крошкам и ссылке на пакеты направления -->
  <div class="page">
    <div class="head">
      <h1 data-testid="import-draft-title">
        {{ draft && draft.status !== 'draft' ? 'Пакет' : 'Черновик' }} #{{ id }}
      </h1>
      <p v-if="draft" class="muted small" data-testid="import-draft-meta">
        {{ importWhen(draft.created_at) }} · загрузил {{ draft.author_email || '—' }}
        <template v-if="draft.month"> · месяц {{ draft.month }}</template>
        <template v-if="draft.replace_of"> · заменил черновик #{{ draft.replace_of }}</template>
        <template v-if="draft.applied_at"> · применён {{ importWhen(draft.applied_at) }}</template>
      </p>
    </div>
    <ImportWizard v-if="draft" :key="draft.id" :draft="draft"
                  @changed="onChanged" @removed="onRemoved" @replace="replaceDraft" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ImportWizard from '../components/ImportWizard.vue'
import { importsApi } from '../api/endpoints'
import { importWhen, type ImportDraft } from '../domain/importBatch'
import { usePageLabel } from '../composables/usePageLabel'

const route = useRoute()
const router = useRouter()
/** подпись страницы для крошек каркаса («Perf Review › Импорт данных › <направление> ›
 *  Черновик #N»); отдельной кнопки закрытия у страницы нет */
const pageLabel = usePageLabel()

// тип и номер — параметры пути: переход между пакетами реиспользует компонент — читаем
// по адресу, память «роутер не перемонтирует»
const type = computed(() => String(route.params.type || ''))
const id = computed(() => Number(route.params.id))
const home = computed(() => `/imports/${type.value}`)

const draft = ref<ImportDraft | null>(null)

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

/** черновик удалён — работа продолжается на странице направления; заменой записи истории:
 *  «назад» из списка не возвращает на удалённый пакет */
function onRemoved() {
  void router.replace(home.value)
}

/** исправленный файл — замена черновика (или пересборка истёкшего): новый пакет открывается
 *  заменой записи истории — «назад» из него ведёт к странице направления, а не к удалённому */
async function replaceDraft(file: File) {
  const d = draft.value
  if (!d) return
  const params: { month?: string; replace_of: number } = { replace_of: d.id }
  if (d.month) params.month = d.month
  const { batch_id } = await importsApi.preview(d.type, file, params)
  void router.replace(`/imports/${d.type}/${batch_id}`)
}
</script>

<style scoped>
.head { margin-bottom: 6px; }
.head h1 { margin: 6px 0 2px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

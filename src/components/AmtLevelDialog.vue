<template>
  <!-- Расшифровка уровня АМТ (change position-dictionaries): правка общей строки
       глоссария (тип руководителя — read-only, её задаёт файл) и добавление
       расшифровки уровню без неё (приёмка 20.12): POST /staff/amt/levels, тип —
       из типов существующих расшифровок. Ошибки API — глобальным каналом, успех —
       тостом -->
  <Dialog v-model:visible="visible" modal
          :header="header" :style="{ width: '560px', maxWidth: '94vw' }"
          data-testid="amt-level-dialog">
    <Message v-if="errors.size" severity="error" :closable="false" data-testid="amt-level-errors">
      Ошибок: {{ errors.size }} — запрос не отправлен, исправьте поля ниже.
    </Message>
    <div class="level-form">
      <template v-if="level">
        <p class="muted small">Тип руководителя: <b>{{ level.kind }}</b> — задаётся файлом-справочником.</p>
      </template>
      <template v-else>
        <label>Тип руководителя
          <Select v-model="kind" :options="kinds" placeholder="тип из существующих расшифровок"
                  :aria-invalid="hasError('kind') || undefined"
                  :aria-describedby="hasError('kind') ? 'amt-level-err-kind' : undefined"
                  data-testid="amt-level-kind-select" />
          <small v-if="hasError('kind')" id="amt-level-err-kind" class="f-err">{{ errors.get('kind') }}</small>
        </label>
      </template>
      <label>Название
        <InputText v-model="title" :aria-invalid="hasError('title') || undefined"
                   data-testid="amt-level-title-input" />
        <small v-if="hasError('title')" class="f-err">{{ errors.get('title') }}</small>
      </label>
      <label>Описание
        <Textarea v-model="description" rows="3" auto-resize data-testid="amt-level-description-input" />
      </label>
      <label>Комментарий
        <Textarea v-model="comment" rows="2" auto-resize data-testid="amt-level-comment-input" />
      </label>
      <label>Пример
        <Textarea v-model="example" rows="2" auto-resize data-testid="amt-level-example-input" />
      </label>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="amt-level-cancel"
              @click="visible = false" />
      <Button label="Сохранить" :loading="busy" data-testid="amt-level-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { amtApi, type AmtLevelOut } from '../api/endpoints'
import { ApiError } from '../api/errors'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ level: AmtLevelOut | null; addCode?: string | null; kinds?: string[] }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

const header = computed(() =>
  props.level ? `Расшифровка уровня ${props.level.code}` : `Новая расшифровка уровня ${props.addCode ?? ''}`)

const kind = ref('')
const title = ref('')
const description = ref('')
const comment = ref('')
const example = ref('')
const busy = ref(false)

const errors = ref(new Map<string, string>())
const hasError = (field: string) => errors.value.has(field)

// каждое открытие — с чистого состояния: поля собраны с той строки глоссария, которую правят
watch(visible, (open) => {
  if (!open) return
  kind.value = ''
  title.value = props.level?.title ?? ''
  description.value = props.level?.description ?? ''
  comment.value = props.level?.comment ?? ''
  example.value = props.level?.example ?? ''
  errors.value = new Map()
  busy.value = false
}, { immediate: true })

/** отказ сервера 422 — перечень «поле — причина» к полям (по e.status не ветвим) */
function collectServerErrors(e: unknown): boolean {
  const detail = e instanceof ApiError ? e.detail : undefined
  if (!Array.isArray(detail)) return false
  const map = new Map<string, string>()
  for (const item of detail as { loc?: unknown[]; msg?: string }[]) {
    const field = Array.isArray(item.loc) ? String(item.loc[1]) : ''
    if (field && item.msg && !map.has(field)) map.set(field, item.msg)
  }
  if (!map.size) return false
  errors.value = map
  return true
}

async function submit() {
  const l = props.level
  if (l) {
    busy.value = true
    try {
      await amtApi.patchLevel(l.id, {
        title: title.value.trim(),
        description: description.value,
        comment: comment.value,
        example: example.value,
      })
      toast.add({ severity: 'success', life: 4000, summary: 'Расшифровка сохранена', detail: l.code })
      visible.value = false
      emit('saved')
    } catch { /* ошибка показана глобальным каналом */ } finally {
      busy.value = false
    }
    return
  }
  // добавление: тип обязателен (сервер бракует пустой), код уровня — у карточки
  if (!props.addCode) return
  const map = new Map<string, string>()
  if (!kind.value) map.set('kind', 'выберите тип — типы задаёт глоссарий')
  errors.value = map
  if (map.size) return
  busy.value = true
  try {
    await amtApi.createLevel({
      code: props.addCode,
      kind: kind.value,
      title: title.value.trim(),
      description: description.value,
      comment: comment.value,
      example: example.value,
    })
    toast.add({ severity: 'success', life: 4000, summary: 'Расшифровка добавлена', detail: props.addCode })
    visible.value = false
    emit('saved')
  } catch (e) {
    collectServerErrors(e)
    /* текст ошибки — глобальным каналом */
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.level-form { display: flex; flex-direction: column; gap: 10px; }
.level-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.level-form :deep(.p-select) { width: 100%; }
.level-form p { margin: 0; }
.f-err { color: var(--t-danger); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

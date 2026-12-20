<template>
  <!-- Расшифровка уровня АМТ (change position-dictionaries): общая строка глоссария
       (тип руководителя — read-only, её задаёт файл), название, описание, комментарий
       и пример — AmtLevelPatch. Ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal :header="`Расшифровка уровня ${level?.code || ''}`"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="amt-level-dialog">
    <div class="level-form">
      <p class="muted small">Тип руководителя: <b>{{ level?.kind }}</b> — задаётся файлом-справочником.</p>
      <label>Название
        <InputText v-model="title" data-testid="amt-level-title-input" />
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
import { ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Textarea from 'primevue/textarea'
import { amtApi, type AmtLevelOut } from '../api/endpoints'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ level: AmtLevelOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

const title = ref('')
const description = ref('')
const comment = ref('')
const example = ref('')
const busy = ref(false)

// каждое открытие — с чистого состояния: поля собраны с той строки глоссария, которую правят
watch(visible, (open) => {
  if (!open) return
  title.value = props.level?.title ?? ''
  description.value = props.level?.description ?? ''
  comment.value = props.level?.comment ?? ''
  example.value = props.level?.example ?? ''
  busy.value = false
}, { immediate: true })

async function submit() {
  const l = props.level
  if (!l) return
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
}
</script>

<style scoped>
.level-form { display: flex; flex-direction: column; gap: 10px; }
.level-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.level-form p { margin: 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

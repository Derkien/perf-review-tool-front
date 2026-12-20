<template>
  <!-- Правка описания должности АМТ (change position-dictionaries): направление,
       краткое и полное описание — AmtCodePatch; код должности и уровни правит файл-справочник.
       Ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal :header="`Описание должности ${code?.code || ''}`"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="amt-code-dialog">
    <div class="code-form">
      <label>Направление
        <InputText v-model="activity" data-testid="amt-code-activity-input" />
      </label>
      <label>Краткое описание
        <InputText v-model="descriptionShort" data-testid="amt-code-short-input" />
      </label>
      <label>Полное описание
        <Textarea v-model="description" rows="4" auto-resize data-testid="amt-code-description-input" />
      </label>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="amt-code-cancel"
              @click="visible = false" />
      <Button label="Сохранить" :loading="busy" data-testid="amt-code-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Textarea from 'primevue/textarea'
import { amtApi, type AmtCodeOut } from '../api/endpoints'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ code: AmtCodeOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

const activity = ref('')
const descriptionShort = ref('')
const description = ref('')
const busy = ref(false)

// каждое открытие — с чистого состояния: поля собраны с того кода, который правят
watch(visible, (open) => {
  if (!open) return
  activity.value = props.code?.activity ?? ''
  descriptionShort.value = props.code?.description_short ?? ''
  description.value = props.code?.description ?? ''
  busy.value = false
}, { immediate: true })

async function submit() {
  const c = props.code
  if (!c) return
  busy.value = true
  try {
    await amtApi.patchCode(c.id, {
      activity: activity.value.trim(),
      description_short: descriptionShort.value.trim(),
      description: description.value,
    })
    toast.add({ severity: 'success', life: 4000, summary: 'Описание сохранено', detail: c.code })
    visible.value = false
    emit('saved')
  } catch { /* ошибка показана глобальным каналом */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.code-form { display: flex; flex-direction: column; gap: 10px; }
.code-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
</style>

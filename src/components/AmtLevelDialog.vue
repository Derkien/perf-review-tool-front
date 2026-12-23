<template>
  <!-- Уровень должности АМТ — создание и правка (change amt-manual-edit): код уровня
       задаётся при создании (ключ, на который ссылаются вилки и наши ставки), название
       и описание правятся. Проверка на «Сохранить» — те же правила, что на сервере (Ф1):
       ошибки у поля и сводкой, запрос не уходит, ввод сохранён; отказ сервера — к полям.
       Окно в границах экрана (К3). Ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal
          :header="level ? 'Уровень должности АМТ' : `Новый уровень — ${code?.code || ''}`"
          :style="{ width: '520px', maxWidth: '94vw' }" data-testid="amt-level-dialog">
    <Message v-if="errors.size" severity="error" :closable="false" data-testid="amt-level-errors">
      Ошибок: {{ errors.size }} — запрос не отправлен, исправьте поля ниже.
    </Message>
    <div class="level-form">
      <label>Код уровня
        <InputText v-model="levelCode" :disabled="!!level" maxlength="16"
                   :aria-invalid="hasError('level_code') || undefined"
                   :aria-describedby="hasError('level_code') ? 'amt-level-err-code' : undefined"
                   data-testid="amt-level-code-input" />
        <small v-if="hasError('level_code')" id="amt-level-err-code" class="f-err">
          {{ errors.get('level_code') }}</small>
        <small v-else-if="level" class="muted">Код не меняется — на него ссылаются вилки и наши ставки.</small>
      </label>
      <label>Название
        <InputText v-model="title" maxlength="255" data-testid="amt-level-title-input" />
      </label>
      <label>Описание
        <Textarea v-model="description" rows="4" auto-resize data-testid="amt-level-description-input" />
      </label>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="amt-level-cancel"
              @click="visible = false" />
      <Button :label="level ? 'Сохранить' : 'Добавить'" :loading="busy"
              data-testid="amt-level-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Textarea from 'primevue/textarea'
import { amtApi, type AmtCodeLevelOut, type AmtCodeOut } from '../api/endpoints'
import { fieldErrors } from '../api/errors'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ code: AmtCodeOut | null; level: AmtCodeLevelOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

const levelCode = ref('')
const title = ref('')
const description = ref('')
const busy = ref(false)

/** ошибки полей: ключ — имя поля AmtLevelIn / AmtLevelPatch (как в loc сервера) */
const errors = ref(new Map<string, string>())
const hasError = (field: string) => errors.value.has(field)

// каждое открытие — с чистого состояния: поля собраны с того уровня, который правят
watch(visible, (open) => {
  if (!open) return
  levelCode.value = props.level?.level_code ?? ''
  title.value = props.level?.level_title ?? ''
  description.value = props.level?.description ?? ''
  errors.value = new Map()
  busy.value = false
}, { immediate: true })

/** проверка на отправке (те же правила, что на сервере): ошибка у поля, запрос не уходит */
function validate(): boolean {
  const map = new Map<string, string>()
  if (!levelCode.value.trim()) map.set('level_code', 'укажите код уровня')
  errors.value = map
  return map.size === 0
}

async function submit() {
  const c = props.code
  if (!c || !validate()) return
  busy.value = true
  const name = `${c.code} · ${levelCode.value.trim()}`
  try {
    if (props.level) {
      await amtApi.patchLevel(props.level.id, {
        level_title: title.value.trim(), description: description.value,
      })
      toast.add({ severity: 'success', life: 4000, summary: 'Уровень сохранён', detail: name })
    } else {
      await amtApi.createLevel({
        amt_code: c.code, level_code: levelCode.value.trim(),
        level_title: title.value.trim(), description: description.value,
      })
      toast.add({ severity: 'success', life: 4000, summary: 'Уровень добавлен', detail: name })
    }
    visible.value = false
    emit('saved')
  } catch (e) {
    // отказ сервера 422 — перечень «поле — причина» к тем же полям; текст — глобальный канал
    const server = fieldErrors(e)
    errors.value = server.size ? server : new Map()
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.level-form { display: flex; flex-direction: column; gap: 10px; }
.level-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.f-err { color: var(--t-danger); }
.muted { color: var(--t-text-subtle); font-size: 0.78rem; }
</style>

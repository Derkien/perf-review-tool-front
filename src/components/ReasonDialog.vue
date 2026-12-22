<template>
  <!-- Причина прерывания (правило Ф6: «если отмена, то почему, аннулировать, то почему…
       ВЕЗДЕ»): единое окно любого отменяющего действия — пресет из справочника (обязателен)
       + комментарий. Запрос делает вызвавший: он знает действие и показывает результат;
       слот — пояснение «что будет» над формой. -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '520px', maxWidth: '94vw' }" :data-testid="testId">
    <div class="reason-body">
      <slot />
      <section class="form">
        <div class="field">
          <label class="field-label" :for="`${uid}-preset`">
            Причина <b class="req">*</b> <span class="muted">— из справочника</span>
          </label>
          <!-- опции — строки-значения справочника: без option-label/option-value -->
          <Select v-model="reason" :input-id="`${uid}-preset`" :options="options"
                  placeholder="Выберите причину" class="w100" data-testid="reason-preset" />
        </div>
        <label class="field">
          <span class="field-label">Комментарий <span class="muted">— необязательно</span></span>
          <Textarea v-model="comment" rows="3" :maxlength="COMMENT_MAX" class="w100"
                    data-testid="reason-comment" aria-label="Комментарий к причине"
                    placeholder="Например: запущен не тому сотруднику — запустим отдельно" />
        </label>
      </section>
    </div>

    <template #footer>
      <Button label="Отмена" text data-testid="reason-cancel" @click="visible = false" />
      <Button :label="confirmLabel" severity="danger" :disabled="!reason" :loading="busy"
              data-testid="reason-confirm" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { dictionariesApi } from '../api/endpoints'

const props = withDefaults(defineProps<{
  header: string
  /** справочник причин — код, зарегистрированный в беке (DictCode); значения редактирует админ */
  dictCode: string
  confirmLabel: string
  /** запрос в полёте: кнопка ждёт, повторный клик не уходит */
  busy?: boolean
  testId?: string
}>(), { busy: false, testId: 'reason-dialog' })
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ confirm: [payload: { reason: string; comment: string }] }>()

const COMMENT_MAX = 500
const uid = useId()
const options = ref<string[]>([])
const reason = ref('')
const comment = ref('')

// окно могло быть закрыто с выбранной причиной — новое открытие начинается с чистой формы;
// immediate: окно может смонтироваться уже открытым (состояние в адресе)
watch(visible, (open) => {
  if (!open) return
  options.value = []
  reason.value = ''
  comment.value = ''
  dictionariesApi.items(props.dictCode)
    .then((dict) => { options.value = dict.map((d) => d.value) })
    .catch(() => { /* ошибку уже показал raise (глобальный тост) */ })
}, { immediate: true })

function submit() {
  if (!reason.value) return
  emit('confirm', { reason: reason.value, comment: comment.value.trim() })
}
</script>

<style scoped>
.reason-body { display: flex; flex-direction: column; gap: 16px; }
.form { display: flex; flex-direction: column; gap: 16px; padding-top: 18px;
  border-top: 1px solid var(--t-border); }
.form:first-child { padding-top: 0; border-top: none; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.field-label .muted { font-weight: 400; }
.req { color: var(--t-danger); }
.w100 { width: 100%; }
.muted { color: var(--t-text-subtle); }
</style>

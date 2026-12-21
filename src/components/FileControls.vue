<template>
  <!-- файловые операции одним блоком (дизайн-схема, docs/standards/03-UI-DESIGN.md §4):
       «скачать → заполнить → загрузить» — две подписанные кнопки одного размера; выбор
       файла сразу запускает обработку -->
  <div class="file-controls" data-testid="file-controls">
    <slot name="start" />
    <Button v-if="template" :icon="`pi pi-${templateIcon}`" :label="template" size="small"
            severity="secondary" v-tooltip.top="templateTip" :loading="loading"
            :data-testid="templateTestid" @click="emit('template')" />
    <!-- «Шаблон с данными» (заказчик 21.12: «скачать предзаполненную информацию, чтобы я
         шаблон уже мог скачать и посмотреть, как туда ложится эта инфа») — тем, у кого
         есть право на выгрузку этих данных; подпись решает страница -->
    <Button v-if="filledLabel" icon="pi pi-file-export" :label="filledLabel" size="small"
            severity="secondary" v-tooltip.top="filledTip" :loading="loading"
            :data-testid="filledTestid" @click="emit('filled')" />
    <FileUpload ref="upload" mode="basic" custom-upload choose-icon="pi pi-upload"
                :choose-label="uploadLabel" :accept="accept" :disabled="disabled"
                :choose-button-props="{ size: 'small' }" :data-testid="uploadTestid"
                class="file-controls-upload" @select="onSelect">
      <!-- родная подпись выбранного файла («No file chosen») не показывается -->
      <template #filelabel><span /></template>
    </FileUpload>
    <span v-if="hold && file" class="file-chip" :data-testid="chipTestid">
      {{ file.name }}
      <i class="pi pi-times" role="button" aria-label="Убрать файл" @click="clear" />
    </span>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import FileUpload from 'primevue/fileupload'

/** подпись кнопки скачивания; нет — кнопки нет */
const props = withDefaults(defineProps<{
  template?: string | null
  /** суффиксы существующих классов PrimeIcons: download — «скачать файл», file-export —
   *  «выгрузить текущее для обратной загрузки» (класса pi-export в наборе нет — пустая иконка) */
  templateIcon?: 'download' | 'file-export'
  templateTip?: string
  templateTestid?: string
  /** подпись кнопки «Шаблон с данными»; нет — кнопки нет */
  filledLabel?: string | null
  filledTip?: string
  filledTestid?: string
  uploadLabel: string
  accept?: string
  /** файл не обрабатывается сразу — до обработки нужны другие параметры (показывается имя файла) */
  hold?: boolean
  loading?: boolean
  disabled?: boolean
  uploadTestid?: string
}>(), {
  template: null, templateIcon: 'download', templateTip: '', templateTestid: undefined,
  filledLabel: null, filledTip: '', filledTestid: undefined,
  accept: undefined, hold: false, loading: false, disabled: false, uploadTestid: undefined,
})
const emit = defineEmits<{ (e: 'template'): void; (e: 'filled'): void
  (e: 'select', file: File): void; (e: 'clear'): void }>()

/** clear() — метод экземпляра FileUpload (defineExpose), в типе компонента его нет */
type FileUploadExposes = { clear: () => void }
const upload = ref<(InstanceType<typeof FileUpload> & FileUploadExposes) | null>(null)
const file = ref<File | null>(null)
const chipTestid = computed(() => (props.uploadTestid ? `${props.uploadTestid}-chip` : 'file-chip'))

function onSelect(ev: { files: File[] }) {
  const chosen = ev.files?.[0]
  if (!chosen) return
  if (props.hold) {
    file.value = chosen
    emit('select', chosen)
    return
  }
  emit('select', chosen)
  // сброс выбора: тот же файл выбирается повторно (иначе событие не придёт)
  upload.value?.clear()
}
function clear() {
  file.value = null
  upload.value?.clear()
  emit('clear')
}
</script>

<style scoped>
.file-controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.file-chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  background: var(--t-primary-tint); border-radius: 999px; padding: 3px 10px; font-size: .85rem; }
.file-chip .pi-times { cursor: pointer; font-size: .75rem; }
</style>

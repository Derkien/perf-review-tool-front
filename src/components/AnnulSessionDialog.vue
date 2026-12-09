<template>
  <!-- Аннулирование сессий: одна модалка для реестра (ids выбранных / filter) и
       карточки сотрудника (ids=[id]). Состав и последствия — до нажатия.
       Одно действие для любых сессий: аннулирование отменяет и результат
       завершённой; защита от ошибки — повторным «точно?», а не галочкой-режимом. -->
  <Dialog v-model:visible="visible" modal header="Аннулировать сессии"
          style="width: 560px" data-testid="annul-dialog">
    <!-- содержимое грузится превью: сброс при каждом открытии, загрузка вместо старых имён -->
    <div v-if="loading" class="muted small" data-testid="annul-preview-loading">Загрузка состава…</div>
    <template v-else-if="preview">
      <div class="kv"><span>Кого</span>
        <b>{{ total }} {{ sessionsWord(total) }} · {{ preview.employees }} сотр.</b>
      </div>
      <ul class="who" data-testid="annul-who">
        <li v-if="preview.active.count">в работе / на утверждении: {{ preview.active.count }} —
          {{ preview.active.names.join(', ') }}{{ moreActive ? ` и ещё ${moreActive} сотр.` : '' }}</li>
        <li v-if="preview.results.count">завершённые: {{ preview.results.count }} —
          {{ preview.results.names.join(', ') }}{{ moreResults ? ` и ещё ${moreResults} сотр.` : '' }}</li>
      </ul>
      <div class="effects">
        <b>Что будет</b>
        <ul>
          <li v-if="preview.active.count">задания сессии отменяются;</li>
          <li>оценки не засчитываются — в свежести, радаре и покрытии её не будет;</li>
          <li v-if="preview.results.count" data-testid="annul-results-note">
            результат завершённых сейчас засчитан — <b>{{ employeesTo(preview.results.employees) }}</b>
            понадобится переоценка;</li>
          <li>участникам уйдёт уведомление с причиной; сами оценки сохранятся — их можно посмотреть.</li>
        </ul>
      </div>
      <label>Причина (обязательна)
        <Textarea v-model="reason" rows="3" :maxlength="REASON_MAX" class="w100"
                  data-testid="annul-reason" aria-label="Причина аннулирования"
                  placeholder="Почему аннулируется — попадёт в уведомление участникам и в аудит" />
      </label>
      <label class="chk">
        <Checkbox v-model="relaunch" binary data-testid="annul-relaunch" />
        <span>Перезапустить по активной версии</span>
        <i class="pi pi-info-circle muted" data-testid="annul-relaunch-hint"
           v-tooltip.top="'Сразу запустить сотрудникам новые сессии по активной версии с прежней целью и утверждающим; отказ запуска не отменит аннулирование'" />
      </label>
      <div class="annul-actions">
        <Button label="Отмена" size="small" text @click="visible = false" />
        <Button label="Аннулировать" severity="danger" size="small" :loading="busy"
                :disabled="!canConfirm" data-testid="annul-confirm" @click="submit" />
      </div>
    </template>
    <div v-else class="muted small" data-testid="annul-preview-error">
      Состав не загрузился — закройте окно и откройте снова.
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import { adminSessionsApi, type AnnulPreview, type AnnulSelection } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'

const props = defineProps<{ selection: AnnulSelection }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ annulled: [] }>()

const toast = useToast()
const confirmDialog = useAppConfirm()

const REASON_MAX = 500
const loading = ref(false)
const busy = ref(false)
const preview = ref<AnnulPreview | null>(null)
const failed = ref(false)
const reason = ref('')
const relaunch = ref(false)

const total = computed(() =>
  preview.value ? preview.value.active.count + preview.value.results.count : 0)
/** имена бэк отдаёт до 5; свыше — «и ещё K сотрудников» */
const moreActive = computed(() =>
  preview.value ? Math.max(0, preview.value.active.count - preview.value.active.names.length) : 0)
const moreResults = computed(() =>
  preview.value ? Math.max(0, preview.value.results.count - preview.value.results.names.length) : 0)
/** 1 сессия / 2 сессии / 5 сессий */
function sessionsWord(n: number): string {
  return n === 1 ? 'сессия' : n > 1 && n < 5 ? 'сессии' : 'сессий'
}
/** 1 сотруднику / 2 сотрудникам / 5 сотрудникам */
function employeesTo(n: number): string {
  return `${n} ${n === 1 ? 'сотруднику' : 'сотрудникам'}`
}
const canConfirm = computed(() => !!reason.value.trim())

watch(visible, (open) => {
  if (!open) return
  // сброс состояния прошлого открытия до запроса — никаких старых имён
  preview.value = null
  failed.value = false
  reason.value = ''
  relaunch.value = false
  loading.value = true
  adminSessionsApi.annulPreview(props.selection)
    .then((p) => { preview.value = p })
    .catch(() => { failed.value = true })  // ошибку уже показал raise; здесь — состояние окна
    .finally(() => { loading.value = false })
})

async function submit() {
  if (!canConfirm.value) return
  // в выборке есть завершённые — их результат перестанет засчитываться,
  // необратимо: повторное подтверждение называет цену (число переоценок)
  if (preview.value?.results.count) {
    const ok = await confirmDialog.ask({
      header: 'Точно аннулировать?',
      message: 'Результаты завершённых сессий перестанут засчитываться: '
        + `${employeesTo(preview.value.results.employees)} понадобится переоценка. `
        + 'Отменить аннулирование будет нельзя.',
      okLabel: 'Аннулировать', danger: true,
    })
    if (ok === null) return
  }
  busy.value = true
  try {
    const res = await adminSessionsApi.annul({
      ...props.selection, reason: reason.value.trim(), relaunch: relaunch.value,
    })
    toast.add({ severity: 'success', life: 5000,
      summary: `Аннулировано: ${res.annulled.length} · пропущено: ${res.skipped.length}`
        + (res.relaunched.length ? ` · перезапущено: ${res.relaunched.length}` : '') })
    if (res.relaunch_failed.length) {
      toast.add({ severity: 'info', life: 9000, summary: 'Перезапуск не прошёл',
        detail: res.relaunch_failed.map((f) => `сотр. #${f.employee_id}: ${f.detail}`).join('; ') })
    }
    visible.value = false
    emit('annulled')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.kv { display: flex; justify-content: space-between; gap: 10px; font-size: 0.9rem; }
.who { margin: 6px 0; padding-left: 18px; font-size: 0.85rem; }
.effects { margin-top: 10px; font-size: 0.85rem; }
.effects ul { margin: 4px 0 8px; padding-left: 18px; }
.chk { display: flex; align-items: center; gap: 8px; font-size: 0.85rem; cursor: pointer; }
.annul-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
label.chk { flex-direction: row; }
.w100 { width: 100%; box-sizing: border-box; }
.small { font-size: 0.78rem; }
.muted { color: #64748b; }
</style>

<template>
  <!-- Решение по стороне под угрозой (change competency-assessor-exception): одна
       модалка в двух режимах — дать разрешение «Оставить на этой сессии» (причина
       обязательна, аудит) и отменить его. Ошибки 409/422 показывает глобальный тост
       raise() — вторым каналом не дублируем. -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="side-permission-dialog">
    <section>
      <p class="eyebrow">Кого</p>
      <ul class="kv-list" data-testid="permission-whom">
        <li>Сотрудник: <b>{{ employeeName }}</b></li>
        <li>Сессия #{{ sessionId }}</li>
        <li>Сторона: {{ typeTitle }}</li>
        <li>Исполнитель: {{ actingName }}</li>
        <li v-if="mode === 'revoke' && grantedByName">
          Разрешение: {{ grantedByName }}<template v-if="grantedAt"> · {{ permDate(grantedAt) }}</template></li>
      </ul>
    </section>

    <section>
      <p class="eyebrow">Что будет
        <i class="pi pi-info-circle muted" data-testid="permission-rule-info"
           v-tooltip.top="{ value: RULE, class: 'tip-wide' }" /></p>
      <ul v-if="mode === 'grant'" class="effects">
        <li>исполнитель сможет вносить отметки и подтвердить только эту сторону —
          до закрытия сессии;</li>
        <li>в других сессиях и при запуске права у него не появляется;</li>
        <li>решение запишется в журнал аудита с причиной; отменить можно в блоке сессии.</li>
      </ul>
      <ul v-else class="effects">
        <li>исполнитель потеряет возможность работать со стороной — его задание
          стороны отменяется;</li>
        <li>сторона снова «под угрозой срыва» — решение нужно заново;</li>
        <li>исполнитель получит уведомление.</li>
      </ul>
    </section>

    <section v-if="mode === 'grant'" class="form">
      <p class="eyebrow">Почему</p>
      <label class="field">
        <span class="field-label">Причина <b class="req">*</b>
          <span class="muted small counter">{{ reason.length }} / {{ REASON_MAX }}</span></span>
        <Textarea v-model="reason" rows="2" :maxlength="REASON_MAX" class="w100"
                  data-testid="keep-assessor-reason" aria-label="Причина разрешения"
                  placeholder="Почему исполнителя оставляем без права роли — попадёт в аудит" />
      </label>
    </section>

    <template #footer>
      <Button label="Отмена" text @click="visible = false" />
      <Button v-if="mode === 'grant'" label="Оставить" severity="primary" :loading="busy"
              :disabled="!reason.trim()" data-testid="keep-assessor-confirm" @click="submit" />
      <Button v-else label="Отменить разрешение" severity="danger" outlined :loading="busy"
              data-testid="revoke-permission-confirm" @click="revokeVisible = true" />
    </template>
  </Dialog>

  <!-- отзыв разрешения — с причиной (Ф6): пресет из справочника, причина — в
       записи разрешения рядом с revoked_by_user_id -->
  <ReasonDialog v-model:visible="revokeVisible" header="Отменить разрешение"
                dict-code="side-permission-revoke-reason" confirm-label="Отменить разрешение"
                test-id="revoke-permission-reason-dialog" :busy="busy"
                @confirm="confirmRevoke">
    <p class="muted small" style="margin:0">
      {{ employeeName }}: исполнитель потеряет возможность работать со стороной
      «{{ typeTitle }}», его задание отменится; сторона снова «под угрозой срыва».
    </p>
  </ReasonDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import ReasonDialog from './ReasonDialog.vue'
import { useToast } from 'primevue/usetoast'
import { competenciesApi } from '../api/endpoints'
import { ASSESSOR_PERMISSION_RULE as RULE, permDate } from '../domain/assessorPermission'

const props = defineProps<{
  mode: 'grant' | 'revoke'
  sessionId: number
  typeCode: string
  typeTitle: string
  actingName: string
  employeeName: string
  grantedByName?: string
  grantedAt?: string
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ decided: [] }>()

const toast = useToast()

const REASON_MAX = 500
const reason = ref('')
const busy = ref(false)

const header = computed(() =>
  props.mode === 'grant' ? 'Оставить на этой сессии' : 'Отменить разрешение')

watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия: старая причина не уйдёт в новое решение
  reason.value = ''
  busy.value = false
  revokeVisible.value = false
})

async function submit() {
  busy.value = true
  try {
    if (props.mode === 'grant') {
      await competenciesApi.grantPermission(props.sessionId, props.typeCode, reason.value.trim())
      toast.add({ severity: 'success', life: 5000,
        summary: 'Исполнитель оставлен на этой сессии' })
    }
    visible.value = false
    emit('decided')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    busy.value = false
  }
}

/** отзыв — вторым шагом, окно причины поверх этого диалога */
const revokeVisible = ref(false)

async function confirmRevoke({ reason, comment }: { reason: string; comment: string }) {
  busy.value = true
  try {
    await competenciesApi.revokePermission(props.sessionId, props.typeCode, reason, comment)
    revokeVisible.value = false
    visible.value = false
    toast.add({ severity: 'success', life: 5000,
      summary: 'Разрешение отменено — сторона ждёт решения' })
    emit('decided')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
section { margin-bottom: 14px; }
.eyebrow { margin: 0 0 8px; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--t-text-subtle); display: flex; align-items: center; gap: 6px; }
.kv-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column;
  gap: 4px; font-size: 0.9rem; color: var(--t-text-2); }
.effects { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column;
  gap: 6px; font-size: 0.875rem; color: var(--t-text-2); }
.effects li { line-height: 1.45; }
.form { display: flex; flex-direction: column; gap: 16px; padding-top: 14px;
  border-top: 1px solid var(--t-border); }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.counter { margin-left: auto; font-weight: 400; }
.req { color: var(--t-danger); }
.w100 { width: 100%; box-sizing: border-box; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>

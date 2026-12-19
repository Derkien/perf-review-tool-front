<template>
  <!-- «Заменить во всех местах» (change external-hr-events): процедура по сотруднику до
       прихода кадра — превью называет места, где он стоит, и последствия; подтверждение
       выполняет решения системы, не трогая кадры и собственные сессии сотрудника.
       Содержимое — с лоадером, состояние сбрасывается при каждом открытии (стандарт
       диалогов); ошибки запроса — инлайн (глобальный тост уже показал endpoints) -->
  <Dialog v-model:visible="visible" modal :header="`Заменить во всех местах · ${employee?.full_name || ''}`"
          :style="{ width: '780px', maxWidth: '94vw' }" data-testid="replace-dialog">
    <p v-if="loading" class="state muted" data-testid="replace-loading">
      Считаем места и последствия…</p>

    <p v-else-if="loadError" class="state state-error" data-testid="replace-error">
      Превью не загрузилось — закройте окно и откройте снова.</p>

    <!-- сервер всегда называет событие со всеми местами — «стоит нигде» читается
         по статусам мест: нет ни одного изменения → «заменять нечего», а не список
         из одних «без изменений» (поймано e2e) -->
    <p v-else-if="!changes" class="state muted" data-testid="replace-empty">
      Сотрудник не стоит ни в одном месте решений системы — заменять нечего.</p>

    <div v-else class="replace-body">
      <p class="eyebrow">Что будет</p>
      <HrEventsBlock :events="plan!.events" kind-label="Замена" testid="replace-hr-events" />
      <p class="muted small">
        Кадры не меняются: сотрудник остаётся действующим, его собственные сессии не
        аннулируются. Пришедший затем кадровый пакет с его деактивацией найдёт только их.
      </p>
      <Message v-if="actionError" severity="error" :closable="false" data-testid="replace-action-error">
        {{ actionError }}
      </Message>
    </div>

    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="replace-cancel"
              @click="visible = false" />
      <Button label="Заменить" :loading="busy" :disabled="loading || loadError || !changes"
              data-testid="replace-confirm" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import { hrEventsApi, type HrEvents } from '../api/endpoints'
import { errMsg } from '../api/errors'
import HrEventsBlock from './HrEventsBlock.vue'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ employee: { id: number; full_name: string } | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ done: [employeeName: string] }>()

const confirmDialog = useAppConfirm()
const toast = useToast()

const plan = ref<HrEvents | null>(null)
const loading = ref(false)
const loadError = ref(false)
const busy = ref(false)
const actionError = ref<string | null>(null)

/** мест, где сотрудник стоит и система заменит его уже сейчас: последствие со статусом
 *  отличным от «без изменений»; ноль — пустое состояние окна */
const changes = computed(() => (plan.value?.events || [])
  .flatMap((e) => e.effects).filter((x) => x.status !== 'none').length)

async function load() {
  if (!props.employee) return
  loading.value = true
  try {
    plan.value = await hrEventsApi.replacePreview(props.employee.id)
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

async function submit() {
  if (!props.employee || !plan.value) return
  const ok = await confirmDialog.ask({
    header: 'Заменить во всех местах?',
    message: `Сотрудник: ${props.employee.full_name}\nМест, где он стоит: ${changes.value}\n\n`
      + 'Решения системы будут заменены — как при его деактивации, но без изменения кадров. '
      + 'Его собственные сессии останутся открытыми.',
    okLabel: 'Заменить', danger: true,
  })
  // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  busy.value = true
  try {
    await hrEventsApi.replace(props.employee.id)
    toast.add({ severity: 'success', life: 5000, summary: 'Заменён во всех местах',
      detail: props.employee.full_name })
    visible.value = false
    emit('done', props.employee.full_name)
  } catch (e) {
    actionError.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

// каждое открытие — с чистого состояния: превью читается под текущего сотрудника
watch(visible, (open) => {
  plan.value = null
  loadError.value = false
  actionError.value = null
  if (open) void load()
}, { immediate: true })
</script>

<style scoped>
.state { margin: 8px 0; }
.state-error { color: var(--t-danger-strong); }
.eyebrow { margin: 0 0 2px; font-size: 0.8rem; font-weight: 600; color: var(--t-text-muted); }
.replace-body > p { margin: 8px 0 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>

<template>
  <!-- Смена роли и блокировка через предпросмотр последствий (change access-rights-matrix):
       открытие → GET impact по выбранной роли/статусу; подтверждение → PATCH; после —
       «Что осталось решить» с теми же ссылками. Содержимое — с лоадером, состояние
       сбрасывается при каждом открытии (стандарт диалогов); ошибки запроса — инлайн,
       глобальный тост уже показал endpoints -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '720px', maxWidth: '94vw' }" data-testid="role-change-dialog">
    <p v-if="impactLoading" class="state muted" data-testid="role-change-loading">
      Считаем последствия…</p>

    <p v-else-if="impactError" class="state state-error" data-testid="role-change-error">
      Предпросмотр не загрузился — закройте окно и откройте снова.</p>

    <div v-else-if="result" class="result-body">
      <p class="eyebrow">Что осталось решить</p>
      <LeftoversList :items="result" @open="visible = false" />
    </div>

    <div v-else class="impact-body">
      <!-- цель: роль и доступ; меняются на месте — предпросмотр перечитывается -->
      <div class="target-row">
        <label>Роль
          <Select v-model="targetRole" :options="roleOptions" option-label="label" option-value="value"
                  size="small" data-testid="role-change-role" />
        </label>
        <label class="target-active">Доступ в систему
          <ToggleSwitch v-model="targetActive" data-testid="role-change-active" />
          <span class="muted small">{{ targetActive ? 'активен' : 'заблокирован' }}</span>
        </label>
      </div>

      <!-- воздействие: права и разделы, которые появятся и пропадут; остатки на человеке -->
      <div v-if="impact" class="impact-grid" data-testid="role-change-impact">
        <div class="impact-col">
          <p class="eyebrow">Получит</p>
          <template v-if="impact.permissions_gained.length">
            <span v-for="p in impact.permissions_gained" :key="p.code" class="right-item">{{ p.title }}</span>
            <span v-if="gainedSections.length" class="muted small">
              разделы: {{ gainedSections.map((s) => s.label).join(', ') }}</span>
          </template>
          <span v-else class="muted small">— ничего нового</span>
        </div>
        <div class="impact-col">
          <p class="eyebrow">Потеряет</p>
          <template v-if="impact.permissions_lost.length">
            <span v-for="p in impact.permissions_lost" :key="p.code" class="right-item">{{ p.title }}</span>
            <span v-if="lostSections.length" class="muted small">
              разделы: {{ lostSections.map((s) => s.label).join(', ') }}</span>
          </template>
          <span v-else class="muted small">— ничего</span>
        </div>
      </div>
      <div v-if="impact?.leftovers.length" class="impact-leftovers">
        <p class="eyebrow">Останется на нём</p>
        <!-- ссылка остатка ведёт в раздел с фильтром по пользователю — диалог закрывается -->
        <LeftoversList :items="impact.leftovers" @open="visible = false" />
      </div>
      <p v-if="blocking" class="muted small" data-testid="role-change-block-note"
         style="margin:8px 0 0">Вход в систему закрывается сразу.</p>
      <Message v-if="blockedReason" severity="warn" :closable="false" data-testid="role-change-blocked">
        {{ blockedReason }}
      </Message>
      <Message v-if="actionError" severity="error" :closable="false" data-testid="role-change-action-error">
        {{ actionError }}
      </Message>
    </div>

    <template #footer>
      <template v-if="!result">
        <Button label="Отмена" severity="secondary" text data-testid="role-change-cancel"
                @click="visible = false" />
        <Button :label="confirmLabel" severity="danger" :loading="busy"
                :disabled="!changed || impactLoading || impactError || !!impact?.blocked_by"
                data-testid="role-change-confirm" @click="submit" />
      </template>
      <template v-else>
        <Button label="Закрыть" severity="secondary" data-testid="role-change-result-close"
                @click="visible = false" />
      </template>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { adminApi, type AdminUserRow, type UserImpact, type UserImpactLeftover } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { roleLabel } from '../domain/roles'
import { sectionsForCodes } from '../domain/rights'
import { useToast } from 'primevue/usetoast'
import LeftoversList from './LeftoversList.vue'

// presetActive: дефолт null обязателен — Boolean-проп без значения Vue кастит в false
const props = withDefaults(defineProps<{
  user: AdminUserRow | null
  /** роли учёток (выбор цели) */
  roles: string[]
  /** предзаданный доступ (кнопка «Заблокировать»/«Разблокировать» строки); null — не задан */
  presetActive?: boolean | null
}>(), { presetActive: null })
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ done: [] }>()

const toast = useToast()

const targetRole = ref('')
const targetActive = ref(true)
const impact = ref<UserImpact | null>(null)
const impactLoading = ref(false)
const impactError = ref(false)
const busy = ref(false)
const actionError = ref<string | null>(null)
/** остатки после применения — вид «Что осталось решить» вместо выбора */
const result = ref<UserImpactLeftover[] | null>(null)

const roleOptions = computed(() => props.roles.map((r) => ({ label: roleLabel(r), value: r })))
const changed = computed(() => !!props.user
  && (targetRole.value !== props.user.role || targetActive.value !== props.user.is_active))
const blocking = computed(() => !!props.user?.is_active && !targetActive.value)
const confirmLabel = computed(() => {
  if (props.user && targetRole.value !== props.user.role) return 'Сменить роль'
  if (props.user && targetActive.value !== props.user.is_active) {
    return targetActive.value ? 'Разблокировать' : 'Заблокировать'
  }
  return 'Применить'
})
const BLOCKED_REASONS: Record<string, string> = {
  self_admin: 'Нельзя применить к своей учётной записи',
  last_admin: 'Это последний активный администратор — снимите роль после назначения второго',
}
const blockedReason = computed(() =>
  impact.value?.blocked_by ? BLOCKED_REASONS[impact.value.blocked_by] : '')

const header = computed(() => {
  const name = props.user?.full_name || props.user?.email || ''
  if (props.user && targetRole.value !== props.user.role) return `Сменить роль — ${name}`
  if (blocking.value) return `Заблокировать учётку — ${name}`
  return `Роль и доступ — ${name}`
})

/** разделы полученных и потерянных прав — производная меню (та же, что в матрице) */
const gainedSections = computed(() => sectionsForCodes((impact.value?.permissions_gained || []).map((p) => p.code)))
const lostSections = computed(() => sectionsForCodes((impact.value?.permissions_lost || []).map((p) => p.code)))

// побеждает последний запрос: выбор роли и статуса меняется рядом — гонки снимает seq
let seq = 0
async function loadImpact() {
  if (!props.user) return
  const s = ++seq
  impactLoading.value = true
  impactError.value = false
  try {
    // не заданный параметр — «не меняется» (контракт impact): передаём только заданное
    const params: { role?: string; is_active?: boolean } = {}
    if (targetRole.value !== props.user.role) params.role = targetRole.value
    if (targetActive.value !== props.user.is_active) params.is_active = targetActive.value
    const res = await adminApi.userImpact(props.user.id as number, params)
    if (s !== seq) return
    impact.value = res
  } catch {
    if (s === seq) impactError.value = true
  } finally {
    if (s === seq) impactLoading.value = false
  }
}

// каждое открытие — с чистого состояния: цель от предзаданного доступа (кнопки строки)
// или текущего состояния пользователя; предпросмотр — под открытого пользователя
watch(visible, (open) => {
  if (!open) return
  actionError.value = null
  result.value = null
  impact.value = null
  targetRole.value = props.user?.role || ''
  targetActive.value = props.presetActive ?? props.user?.is_active ?? true
  void loadImpact()
})
// цель меняется на месте — предпросмотр перечитывается (окно всегда честно)
watch([targetRole, targetActive], () => {
  if (visible.value && !result.value) void loadImpact()
})

async function submit() {
  if (!props.user || !impact.value) return
  busy.value = true
  actionError.value = null
  try {
    const body: { role?: string; is_active?: boolean } = {}
    if (targetRole.value !== props.user.role) body.role = targetRole.value
    if (targetActive.value !== props.user.is_active) body.is_active = targetActive.value
    const res = await adminApi.patchUser(props.user.id as number, body)
    if (res.leftovers?.length) {
      result.value = res.leftovers
    } else {
      toast.add({ severity: 'success', summary: 'Изменения применены',
        detail: props.user.full_name, life: 4000 })
      visible.value = false
    }
    emit('done')
  } catch (e) {
    actionError.value = errMsg(e)
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.state { margin: 8px 0; }
.state-error { color: var(--t-danger-strong); }
.eyebrow { margin: 0 0 4px; font-size: 0.8rem; font-weight: 600; color: var(--t-text-muted); }
.target-row { display: flex; gap: 18px; align-items: flex-start; margin-bottom: 12px; flex-wrap: wrap; }
.target-row label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
.target-active { flex-direction: row !important; align-items: center; }
.impact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.impact-col { display: flex; flex-direction: column; gap: 2px; }
.right-item { font-size: 0.85rem; }
.impact-leftovers { margin-top: 12px; }
.impact-body > p { margin: 8px 0 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>

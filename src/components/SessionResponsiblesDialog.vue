<template>
  <!-- Ответственные сессии (change assessment-session-responsibles): одна модалка
       для карточки и реестра. Видно только состав стороны — действующий и запасные
       — и одно действие: назначить действующим (с причиной и последствиями до
       нажатия). Состав меняют события реестра версии и кадров; блока «Кандидаты»
       и действий над запасными нет (заказчик 14.12: «только смущает пользователя»).
       Состояние — из ответа админ-эндпоинта (имена отдаются только администратору).
       Результат — строкой в окне; ошибки 409/422 — инлайн (глобальный тост уже
       показал endpoints — вторым каналом не дублируем). -->
  <Dialog v-model:visible="visible" modal :style="{ width: '640px', maxWidth: '94vw' }"
          data-testid="responsibles-dialog">
    <template #header>
      <span class="dlg-head">{{ header }}
        <!-- правило исключения из ролевого права (change competency-assessor-exception):
             что будет, если право пропадёт после запуска -->
        <i class="pi pi-info-circle muted" data-testid="responsibles-permission-info"
           v-tooltip.top="{ value: RULE, class: 'tip-wide' }" />
      </span>
    </template>
    <p v-if="loading" class="state muted" data-testid="responsibles-loading">Загрузка состава…</p>

    <p v-else-if="loadError" class="state state-error" data-testid="responsibles-error">
      Состав не загрузился — закройте окно и откройте снова.</p>

    <div v-else-if="data" class="resp-body">
      <p v-if="!data.sides.length" class="state muted">
        Сторон оценки у сессии нет — ответственных не назначается</p>

      <section v-for="side in data.sides" :key="side.type_code || ''"
               class="side" :data-testid="`responsible-side-${side.type_code}`">
        <div class="side-head">
          <b>Оценка · {{ side.type_code }}</b>
          <Tag :value="side.status === 'submitted' ? 'Подтверждена' : 'в работе'"
               :severity="side.status === 'submitted' ? 'success' : 'info'" />
          <Tag v-if="side.at_risk" value="под угрозой срыва" severity="warn"
               v-tooltip.top="{ value: 'Действующий не может оценивать тип\n\nПричина: деактивирован или без права разметки', class: 'tip-wide' }" />
          <span v-if="frozen(side)" class="muted small">состав заморожен</span>
        </div>

        <div v-for="(r, i) in side.responsibles" :key="r.employee_id" class="resp-row"
             :data-testid="`responsible-row-${r.employee_id}`">
          <span class="num">{{ i + 1 }}.</span>
          <span class="who">{{ r.full_name }}</span>
          <span class="role" :class="{ acting: i === 0 }">
            {{ i === 0 ? 'действующий' : 'запасной' }}</span>
          <Tag v-if="!r.is_active" value="деактивирован" severity="danger"
               v-tooltip.top="{ value: 'Сотрудник деактивирован в кадрах\n\nРаботать со стороной не может', class: 'tip-wide' }" />
          <Tag v-else-if="!r.can_assess" value="нет права разметки" severity="warn"
               v-tooltip.top="'Роль учётной записи не позволяет оценивать этот тип'" />
          <!-- замена — только способному запасному (неспособному бэк ответит 422);
               у действующего действий нет: не убрать и повторно не назначить -->
          <Button v-if="canEdit(side) && i > 0 && r.can_assess && r.is_active"
                  class="act" label="Назначить действующим" size="small" text
                  :data-testid="`act-start-${r.employee_id}`" @click="startAct(side, r)" />
        </div>
        <!-- пустой список не «достраивается»: первый в нём — действующий, его даёт
             событие реестра версии -->
        <p v-if="!side.responsibles.length" class="muted small">
          Ответственных нет — назначьте ответственного в реестре версии схемы:
          он станет действующим с заданием</p>

        <!-- результат замены — строкой в окне, тосты его не перекрывают -->
        <Message v-if="notice && notice.side === side.type_code" severity="success" :closable="false"
                 data-testid="responsibles-notice">{{ notice.text }}</Message>

        <!-- форма замены: причина со счётчиком, последствия до нажатия -->
        <div v-if="actTarget && actTarget.side.type_code === side.type_code"
             class="act-form" data-testid="act-form">
          <p class="impact" data-testid="act-impact">
            Кого: <b>{{ actTarget.ref.full_name }}</b> — назначить действующим вместо
            <b>{{ actingName(side) }}</b>.
          </p>
          <ul class="effects">
            <li>открытое задание оценки перейдёт новому действующему, прежнее отменено;</li>
            <li>новому уйдёт уведомление с причиной;</li>
            <li>отметки стороны не меняются.</li>
          </ul>
          <label class="field">
            <span class="field-label">Причина <b class="req">*</b>
              <span class="muted small counter">{{ actReason.length }} / {{ REASON_MAX }}</span></span>
            <Textarea v-model="actReason" rows="2" :maxlength="REASON_MAX" class="w100"
                      data-testid="act-reason" aria-label="Причина замены"
                      placeholder="Почему меняется действующий — попадёт в аудит и уведомление" />
          </label>
          <div class="form-actions">
            <Button label="Назначить" size="small" :loading="busy"
                    :disabled="!actReason.trim()" data-testid="act-confirm" @click="submitAct" />
            <Button label="Отмена" size="small" text data-testid="act-cancel" @click="cancelAct" />
          </div>
        </div>

        <!-- ошибка последнего действия стороны (409/422 бэка) — инлайн; глобальный
             тост raise уже показал — вторым каналом не дублируем -->
        <Message v-if="actionError && actionError.side === side.type_code" severity="error" :closable="false"
                 data-testid="action-error">{{ actionError.text }}</Message>
      </section>

      <!-- подсказка — одна на окно: где меняется состав (в каждой стороне не дублируется) -->
      <p v-if="data.sides.some(canEdit)" class="muted small hint" data-testid="composition-hint">
        Состав меняется в реестре версии схемы — здесь только выбирают, кто действует.
      </p>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { adminSessionsApi, type ResponsibleRef, type SessionResponsibleSide,
  type SessionResponsibles } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { ASSESSOR_PERMISSION_RULE as RULE } from '../domain/assessorPermission'

const props = defineProps<{
  sessionId: number
  employeeName?: string
  /** сессия открыта — состав можно менять; иначе модалка только для чтения */
  editable?: boolean
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ changed: [] }>()

const REASON_MAX = 500

const data = ref<SessionResponsibles | null>(null)
const loading = ref(false)
const loadError = ref(false)
const busy = ref(false)
/** результат и ошибка последнего действия — строкой в своей стороне */
const notice = ref<{ side: string | null; text: string } | null>(null)
const actionError = ref<{ side: string | null; text: string } | null>(null)
/** открытая форма замены: кого назначаем действующим (сторона + сотрудник) */
const actTarget = ref<{ side: SessionResponsibleSide; ref: ResponsibleRef } | null>(null)
const actReason = ref('')

const header = computed(() =>
  `Ответственные сессии${props.employeeName ? ` · ${props.employeeName}` : ''}`)

function canEdit(side: SessionResponsibleSide): boolean {
  return !!props.editable && side.status !== 'submitted'
}
/** подтверждённая сторона — состав заморожен (бэк отвечает 409) */
function frozen(side: SessionResponsibleSide): boolean {
  return side.status === 'submitted'
}
function actingName(side: SessionResponsibleSide): string {
  return side.responsibles[0]?.full_name || '—'
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    data.value = await adminSessionsApi.responsibles(props.sessionId)
  } catch {
    // ошибку уже показал raise; окно остаётся с явным состоянием ошибки
    loadError.value = true
  } finally {
    loading.value = false
  }
}

watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия до запроса — никаких данных и причин прежней сессии
  data.value = null
  actTarget.value = null
  actReason.value = ''
  notice.value = null
  actionError.value = null
  busy.value = false
  void load()
})

function startAct(side: SessionResponsibleSide, ref: ResponsibleRef) {
  actionError.value = null
  notice.value = null
  actTarget.value = { side, ref }
  actReason.value = ''
}
function cancelAct() {
  actTarget.value = null
  actReason.value = ''
}

async function submitAct() {
  const t = actTarget.value
  if (!t || !actReason.value.trim()) return
  busy.value = true
  actionError.value = null
  try {
    await adminSessionsApi.setResponsible(props.sessionId, {
      type_code: t.side.type_code || '', action: 'act',
      employee_id: t.ref.employee_id, reason: actReason.value.trim() })
    notice.value = { side: t.side.type_code, text: `Действующим назначен: ${t.ref.full_name}` }
    actTarget.value = null
    actReason.value = ''
    await load()
    emit('changed')
  } catch (e) {
    // текст бэка (409/422) — инлайн; глобальный тост уже показал raise
    actionError.value = { side: t.side.type_code, text: errMsg(e) }
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.dlg-head { display: inline-flex; align-items: center; gap: 6px; }
.resp-body { display: flex; flex-direction: column; gap: 16px; }
.side { border: 1px solid var(--t-border); border-radius: 10px; padding: 10px 14px;
  display: flex; flex-direction: column; gap: 8px; }
.side-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.resp-row { display: flex; align-items: center; gap: 8px; }
.resp-row .num { color: var(--t-text-subtle); min-width: 18px; }
.resp-row .who { min-width: 200px; }
.role { color: var(--t-text-muted); font-size: 0.85rem; }
.role.acting { color: var(--t-text); font-weight: 600; }
.act { margin-left: auto; }
.act-form { border-top: 1px dashed var(--t-border); padding-top: 10px;
  display: flex; flex-direction: column; gap: 8px; }
.impact { margin: 0; font-size: 0.9rem; color: var(--t-text); }
.effects { list-style: disc; margin: 0; padding-left: 18px; font-size: 0.85rem; color: var(--t-text-2); }
.effects li { line-height: 1.45; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.counter { margin-left: auto; font-weight: 400; }
.req { color: var(--t-danger); }
.form-actions { display: flex; gap: 8px; }
.hint { margin: 0; }
.w100 { width: 100%; box-sizing: border-box; }
.state { margin: 0; font-size: 0.85rem; }
.state-error { color: var(--t-warn); }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>

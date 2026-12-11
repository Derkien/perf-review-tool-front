<template>
  <!-- Ответственные сессии (change assessment-session-responsibles): одна модалка
       для карточки и реестра. Список стороны — снапшот запуска и правок: первый —
       действующий, остальные — запасные; состояние исполнителей и кандидаты — из
       ответа админ-эндпоинта (имена отдаются только администратору). Замена —
       с обязательной причиной и последствиями до нажатия; ошибки 409/422 — инлайн
       (глобальный тост уже показал endpoints — вторым каналом не дублируем). -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '640px', maxWidth: '94vw' }" data-testid="responsibles-dialog">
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
               v-tooltip.top="'Действующий не может оценивать тип: деактивирован или без права разметки'" />
          <span v-if="frozen(side)" class="muted small">состав заморожен</span>
        </div>

        <div v-for="(r, i) in side.responsibles" :key="r.employee_id" class="resp-row"
             :data-testid="`responsible-row-${r.employee_id}`">
          <span class="num">{{ i + 1 }}.</span>
          <span class="who">{{ r.full_name }}</span>
          <span class="role" :class="{ acting: i === 0 }">
            {{ i === 0 ? 'действующий' : 'запасной' }}</span>
          <Tag v-if="!r.is_active" value="деактивирован" severity="danger"
               v-tooltip.top="'Сотрудник деактивирован в кадрах — работать со стороной не может'" />
          <Tag v-else-if="!r.can_assess" value="нет права разметки" severity="warn"
               v-tooltip.top="'Роль учётной записи не позволяет оценивать этот тип'" />
          <span v-if="canEdit(side)" class="acts">
            <!-- замена — только способному запасному (неспособному бэк ответит 422);
                 у действующего действий нет: не убрать и повторно не назначить -->
            <Button v-if="i > 0 && r.can_assess && r.is_active" label="Назначить действующим"
                    size="small" text :data-testid="`act-start-${r.employee_id}`"
                    @click="startAct(side, r)" />
            <Button v-if="i > 0" icon="pi pi-ban" severity="danger" text rounded size="small"
                    aria-label="Убрать из ответственных" :data-testid="`remove-${r.employee_id}`"
                    v-tooltip.top="'Убрать запасного из списка'"
                    @click="askRemove(side, r)" />
          </span>
        </div>
        <!-- пустой список не «достраивается» запасным (бэк отвечает 422): первый в
             нём — действующий; его назначают с причиной из запасных либо событием
             реестра версии -->
        <p v-if="!side.responsibles.length" class="muted small">
          Ответственных нет — назначьте ответственного в реестре версии схемы:
          он станет действующим с заданием</p>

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
            <Button label="Назначить" severity="primary" size="small" :loading="busy"
                    :disabled="!actReason.trim()" data-testid="act-confirm" @click="submitAct" />
            <Button label="Отмена" size="small" text data-testid="act-cancel" @click="cancelAct" />
          </div>
        </div>

        <!-- ошибка последнего действия стороны (409/422 бэка) — инлайн; глобальный
             тост raise уже показал — вторым каналом не дублируем -->
        <Message v-if="actionError" severity="error" :closable="false" data-testid="action-error">
          {{ actionError }}</Message>

        <!-- кандидаты: способные ответственные реестра версии снапшота вне списка -->
        <div v-if="canEdit(side) && side.responsibles.length" class="cands"
             :data-testid="`candidates-${side.type_code}`">
          <b class="cands-title">Кандидаты — ответственные реестра версии схемы, ещё не в списке</b>
          <p v-if="!side.candidates.length" class="muted small" :data-testid="`candidates-empty-${side.type_code}`">
            Кандидатов нет — добавить запасного можно, назначив его ответственным версии схемы</p>
          <div v-for="c in side.candidates" :key="c.employee_id" class="cand-row"
               :data-testid="`candidate-row-${c.employee_id}`">
            <span class="who">{{ c.full_name }}</span>
            <Button label="Добавить запасным" size="small" text
                    :data-testid="`add-candidate-${c.employee_id}`"
                    @click="askAdd(side, c)" />
          </div>
        </div>
      </section>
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
import { useToast } from 'primevue/usetoast'
import { adminSessionsApi, type ResponsibleRef, type SessionResponsibleSide,
  type SessionResponsibles } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'

const props = defineProps<{
  sessionId: number
  employeeName?: string
  /** сессия открыта — состав можно менять; иначе модалка только для чтения */
  editable?: boolean
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ changed: [] }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const REASON_MAX = 500

const data = ref<SessionResponsibles | null>(null)
const loading = ref(false)
const loadError = ref(false)
const busy = ref(false)
const actionError = ref('')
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
  actionError.value = ''
  busy.value = false
  void load()
})

function startAct(side: SessionResponsibleSide, ref: ResponsibleRef) {
  actionError.value = ''
  actTarget.value = { side, ref }
  actReason.value = ''
}
function cancelAct() {
  actTarget.value = null
  actReason.value = ''
}

async function runAction(body: {
  type_code: string; action: 'act' | 'add' | 'remove'; employee_id: number; reason: string
}, successMessage: string) {
  busy.value = true
  actionError.value = ''
  try {
    await adminSessionsApi.setResponsible(props.sessionId, body)
    toast.add({ severity: 'success', life: 5000, summary: successMessage })
    actTarget.value = null
    actReason.value = ''
    await load()
    emit('changed')
  } catch (e) {
    // текст бэка (409/422) — инлайн; глобальный тост уже показал raise
    actionError.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function submitAct() {
  const t = actTarget.value
  if (!t || !actReason.value.trim()) return
  await runAction(
    { type_code: t.side.type_code || '', action: 'act',
      employee_id: t.ref.employee_id, reason: actReason.value.trim() },
    `Действующим назначен: ${t.ref.full_name}`)
}

async function askAdd(side: SessionResponsibleSide, candidate: { employee_id: number; full_name: string }) {
  const ok = await confirmDialog.ask({
    header: 'Добавить запасным',
    message: `Кого: ${candidate.full_name}\nТип: оценка ${side.type_code}\n\n`
      + 'Встанет запасным в конец списка стороны. Задание ему не создаётся — '
      + 'работает действующий. Чтобы передать работу — назначьте его действующим.',
    okLabel: 'Добавить запасным',
  })
  if (ok === null) return
  await runAction(
    { type_code: side.type_code || '', action: 'add', employee_id: candidate.employee_id, reason: '' },
    `Добавлен запасным: ${candidate.full_name}`)
}

async function askRemove(side: SessionResponsibleSide, ref: ResponsibleRef) {
  const ok = await confirmDialog.ask({
    header: 'Убрать из ответственных',
    message: `Кого: ${ref.full_name}\nТип: оценка ${side.type_code}\n\n`
      + 'Покинет список стороны открытой сессии. Задания не меняются — он запасной. '
      + 'Действующего так убрать нельзя: сначала назначьте другого действующим.',
    okLabel: 'Убрать', danger: true,
  })
  if (ok === null) return
  await runAction(
    { type_code: side.type_code || '', action: 'remove', employee_id: ref.employee_id, reason: '' },
    `Убран из ответственных: ${ref.full_name}`)
}
</script>

<style scoped>
.resp-body { display: flex; flex-direction: column; gap: 16px; }
.side { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px;
  display: flex; flex-direction: column; gap: 8px; }
.side-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.resp-row { display: flex; align-items: center; gap: 8px; }
.resp-row .num { color: #64748b; min-width: 18px; }
.resp-row .who { min-width: 200px; }
.role { color: #475569; font-size: 0.85rem; }
.role.acting { color: #0f172a; font-weight: 600; }
.acts { margin-left: auto; display: flex; gap: 4px; align-items: center; }
.act-form { border-top: 1px dashed #e2e8f0; padding-top: 10px;
  display: flex; flex-direction: column; gap: 8px; }
.impact { margin: 0; font-size: 0.9rem; color: #0f172a; }
.effects { list-style: disc; margin: 0; padding-left: 18px; font-size: 0.85rem; color: #1e293b; }
.effects li { line-height: 1.45; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: #334155; }
.counter { margin-left: auto; font-weight: 400; }
.req { color: #dc2626; }
.form-actions { display: flex; gap: 8px; }
.cands { border-top: 1px dashed #e2e8f0; padding-top: 8px;
  display: flex; flex-direction: column; gap: 6px; }
.cands-title { font-size: 0.85rem; }
.cand-row { display: flex; align-items: center; gap: 8px; }
.cand-row .who { min-width: 200px; }
.w100 { width: 100%; box-sizing: border-box; }
.state { margin: 0; font-size: 0.85rem; }
.state-error { color: #b45309; }
.small { font-size: 0.78rem; }
.muted { color: #64748b; }
</style>

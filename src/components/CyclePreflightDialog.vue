<template>
  <!-- Preflight-отчёт ассесментов (change 5): старт сбора ачивок (mode="start",
       карточка цикла) и до-джойн (mode="dojoin", тоже карточка — Н10: управление
       циклом из карточки, дашборд только смотрит) — один диалог. Решения по
       каждому участнику предлагает сервер — только те, что можно сделать в его
       состоянии (allowed_decisions), под каждым — что произойдёт; недопустимые
       не показываются вовсе (приказ 22.12, order:35). Старт — одним переходом
       с картой решений; до-джойн — по строке в идущий цикл (с подготовки) -->
  <Dialog :visible="visible" modal header="Ассесменты участников"
          :style="{ width: 'min(1060px, 96vw)' }" data-testid="preflight-dialog"
          @update:visible="$emit('update:visible', $event)">
    <p class="muted small" style="margin-top:0">
      По каждому участнику — находки (открытые сессии, свежие результаты, дубли)
      и решения, которые можно сделать прямо сейчас: под каждым — что произойдёт.
      Решения, которые противоречат состоянию сотрудника, не предлагаются.
    </p>
    <!-- содержимое грузится запросом (01-TESTING §«Диалог»): лоадер, пока отчёт
         идёт, при отказе — состояние с «Повторить»; никак не «Нет данных» молча.
         При перечитке строки остаются: отказ виден тостом глобального канала -->
    <p v-if="reportBusy && !rows.length" class="muted small" style="margin-top:0"
       data-testid="preflight-loading">Загружаем отчёт по участникам…</p>
    <div v-else-if="reportFailed && !rows.length" class="muted small" style="margin-top:0"
         data-testid="preflight-error">
      Отчёт по участникам не загрузился — решения принять нельзя.
      <Button label="Повторить" size="small" text icon="pi pi-refresh"
              data-testid="preflight-retry" @click="loadReport" />
    </div>
    <!-- фильтры в блоке таблицы (Т2): Участник — поиск по ФИО; «Находки» — составная,
         «Решение» — управление строкой, без фильтра -->
    <AppTable v-else attention-exempt="выбор: выбор решения по участнику в диалоге перед запуском ассесментов — выбирают и идут дальше"
              :value="filteredRows" size="small" data-testid="preflight-table"
              table-testid="preflight" :loading="reportBusy"
              empty-text="Участников в отчёте нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fRow" placeholder="Поиск по участнику" size="small" class="w100"
                     data-testid="preflight-q" />
        </span>
      </template>
      <!-- «Находки» и «Решение» — составная/действия, без сортировки -->
      <Column header="Участник" sortable sort-field="name">
        <template #body="{ data: r }">
          <b>{{ r.name }}</b>
          <span v-if="r.grade" class="muted small"> · {{ r.grade }}</span>
          <Tag v-if="r.deferred" value="не включён" severity="secondary" class="deferred-tag"
               v-tooltip.top="{ value: 'Решение «Не включать»: вне состава цикла\n\nРешения «Зачесть», «Включить в цикл» или «Запустить»\nвозвращают его', class: 'tip-wide' }" />
        </template>
      </Column>
      <Column header="Находки" style="min-width: 340px">
        <template #body="{ data: r }">
          <Tag v-for="s in r.open_sessions" :key="s.session_id"
               :value="`${s.status === 'pending_approval' ? 'на утверждении' : 'открыта'}: ${s.goal}${s.age_days != null ? `, ${s.age_days} дн.` : ''}`"
               :severity="s.urgent ? 'danger' : 'warn'"
               v-tooltip.top="s.urgent ? 'Снапшот сессии — устаревшая версия схемы'
                 : (s.status === 'pending_approval'
                   ? { value: 'Ждёт утверждения\n\nНовая сессия не запускается, пока эта не закрыта', class: 'tip-wide' }
                   : 'Незавершённый ассесмент — хвост')" />
          <!-- «завершить как можно скорее» — на виду, а не только в тултипе -->
          <Tag v-if="r.open_sessions.some((s: { urgent?: boolean }) => s.urgent)"
               value="завершить как можно скорее" severity="danger" data-testid="tail-urgent-hint" />
          <!-- устаревшие версии снапшота хвоста — поимённо: тип · роль · номер
               (change competency-wave-followups), а не только их количество;
               текстом, а не плашкой — длинное имя плашка рвёт по буквам -->
          <div v-for="s in r.open_sessions.filter((x: { stale_versions: unknown[] }) => x.stale_versions?.length)"
               :key="`stale-${s.session_id}`" class="stale-versions"
               :data-testid="`tail-stale-${s.session_id}`">
            <span class="muted small">устарели в снапшоте:</span>
            <span v-for="v in s.stale_versions" :key="v.matrix_id" class="stale-version">
              {{ v.type_code }} · {{ roleLabel(v.role) }} · v{{ v.version }}
            </span>
          </div>
          <!-- дубли — открытые задания ассесмента ВНЕ этого цикла (задания самого цикла
               дублями не считаются) — названы отдельно и с количеством -->
          <Tag v-if="r.duplicates_outside_cycle"
               :value="`дублей вне цикла: ${r.duplicates_outside_cycle}`"
               severity="secondary" data-testid="duplicates-outside-cycle"
               v-tooltip.top="{ value: 'Открытые задания ассесмента, созданные вне этого цикла\n\nЗакройте хвосты или запустите сессию в цикле\n\nЗадания этого цикла дублями не считаются', class: 'tip-wide' }" />
          <Tag v-for="f in r.fresh_sessions" :key="f.session_id"
               :value="`свежая: ${f.goal} (${f.closed_at})`" severity="success"
               v-tooltip.top="{ value: freshTip(f), class: 'tip-wide' }" />
          <span v-if="!r.open_sessions.length && !r.fresh_sessions.length"
                class="muted small">ассесментов нет</span>
        </template>
      </Column>
      <Column header="Решение" style="min-width: 300px">
        <template #body="{ data: r }">
          <!-- только решения, возможные в состоянии сотрудника (сервер);
               у каждого — одна строка «что произойдёт» (order:35) -->
          <div class="decision-list" :data-testid="`preflight-decision-${r.employee_id}`">
            <template v-for="d in r.allowed_decisions" :key="d.decision">
              <label class="decision-row" :for="`pd-${r.employee_id}-${d.decision}`">
                <RadioButton v-model="decisions[r.employee_id]" :value="d.decision"
                             :input-id="`pd-${r.employee_id}-${d.decision}`"
                             :data-testid="`preflight-option-${r.employee_id}-${d.decision}`" />
                <span class="decision-label">
                  {{ DECISION_LABELS[d.decision] || d.decision }}
                  <span v-if="d.decision === r.suggested" class="muted small">— предложено</span>
                </span>
              </label>
              <div class="decision-effect muted small"
                   :data-testid="`preflight-effect-${r.employee_id}-${d.decision}`">
                {{ d.effect }}
              </div>
            </template>
          </div>
          <Button v-if="mode === 'dojoin'" icon="pi pi-user-plus" label="Применить" text rounded
                  size="small" severity="success" class="apply-btn"
                  aria-label="Применить решение"
                  v-tooltip.top="'До-джойн: применить решение сотруднику и включить его в цикл'"
                  :data-testid="`preflight-apply-${r.employee_id}`"
                  :loading="busy && applyTarget === r.employee_id"
                  :disabled="!decisions[r.employee_id]"
                  @click="applyDoJoin(r)" />
        </template>
      </Column>
    </AppTable>
    <div class="dialog-actions" style="margin-top:10px">
      <Button label="Отмена" text @click="$emit('update:visible', false)" />
      <!-- старт — одной кнопкой с картой решений; в до-джойне его нет -->
      <Button v-if="mode === 'start'" :label="`Начать сбор ачивок (${appliedCount})`"
              severity="success"
              :loading="busy" data-testid="preflight-start"
              :disabled="Object.keys(decisions).length < rows.length"
              v-tooltip.top="Object.keys(decisions).length < rows.length
                ? 'Выберите решение по каждому участнику' : ''"
              @click="applyStart" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import RadioButton from 'primevue/radiobutton'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { reviewsApi } from '../api/endpoints'
import { CYCLE_STAGE_NAMES } from '../domain/cycle'
import { roleLabel } from '../domain/roles'

type PreflightRow = Awaited<ReturnType<typeof reviewsApi.competencyPreflight>>['rows'][number]

/** русские имена решений — те же слова, что в строках «что произойдёт» */
const DECISION_LABELS: Record<string, string> = {
  accept: 'Зачесть',
  run: 'Запустить',
  adopt: 'Включить в цикл',
  exclude: 'Не включать',
  notify: 'Оповестить',
  force_close: 'Закрыть хвост',
}

const props = defineProps<{
  cycleId: number
  /** start — переход стадии картой решений; dojoin — применение по строке в идущий цикл */
  mode: 'start' | 'dojoin'
  /** имя перехода для mode="start" (preflight сопровождает только start_self_review) */
  transitionName?: string
  visible: boolean
}>()
const emit = defineEmits<{ (e: 'update:visible', v: boolean): void; (e: 'started'): void;
                           (e: 'applied'): void }>()

const toast = useToast()

const rows = ref<PreflightRow[]>([])
const decisions = ref<Record<number, string>>({})
const busy = ref(false)
const applyTarget = ref(0)
/** состояния содержимого окна: загрузка отчёта и отказ первой загрузки */
const reportBusy = ref(false)
const reportFailed = ref(false)

// поиск по участнику (Т2): Участник — текст
const fRow = ref('')
const filteredRows = computed(() => {
  const s = fRow.value.trim().toLowerCase()
  return s ? rows.value.filter((r) => r.name.toLowerCase().includes(s)) : rows.value
})

/** свежий результат: чем подтверждена полнота сторон — состояние блоком,
 *  стороны строками «метка: значение» (К18) */
function freshTip(f: PreflightRow['fresh_sessions'][number]): string {
  const sides = f.sides
  return [
    'Обе стороны закрыты реальной оценкой в пределах окна свежести',
    '',
    'Кандидат на зачёт без переоценки',
    '',
    sides?.self && `Самооценка: ${sides.self.covered} из ${sides.self.total}`,
    sides?.manager && `Руководитель: ${sides.manager.covered} из ${sides.manager.total}`,
  ].filter(Boolean).join('\n')
}
const appliedCount = computed(() => Object.keys(decisions.value).length)

/** отчёт: решения — предложения сервера; в до-джойне выбор по строке переживает
 *  перечитку после применения другой (иначе выбор, сделанный пока отчёт
 *  обновлялся, молча сбрасывался и применялось предложение), пока он доступен строке.
 *  Своей ошибки не бросает: состояние отказа живёт в окне (reportFailed + «Повторить») */
async function loadReport() {
  reportBusy.value = true
  reportFailed.value = false
  try {
    const report = await reviewsApi.competencyPreflight(props.cycleId)
    const prev = decisions.value
    rows.value = report.rows
    decisions.value = Object.fromEntries(report.rows.map((r) => {
      const kept = prev[r.employee_id]
      const allowed = (r.allowed_decisions ?? []).some((d) => d.decision === kept)
      return [r.employee_id,
        props.mode === 'dojoin' && kept && allowed ? kept : r.suggested]
    }))
  } catch {
    reportFailed.value = true // причину тостит глобальный канал (raise)
  } finally {
    reportBusy.value = false
  }
}

watch(() => props.visible, (v) => {
  if (!v) return
  if (props.mode === 'dojoin') decisions.value = {}  // предложения отчёта, а не выбор из диалога старта
  void loadReport()
})

/** до-джойн: решение применяется одному в идущий цикл, отчёт перечитывается */
async function applyDoJoin(r: PreflightRow) {
  const decision = decisions.value[r.employee_id]
  if (!decision) return
  applyTarget.value = r.employee_id
  busy.value = true
  try {
    await reviewsApi.preflightApply(props.cycleId, r.employee_id, decision)
    toast.add({ severity: 'success',
                summary: `Решение применено: ${DECISION_LABELS[decision] || decision}`, life: 4000 })
    // по применённой строке — новое предложение отчёта
    delete decisions.value[r.employee_id]
    await loadReport()  // отчёт обновился (сессия создана/участник включён)
    emit('applied')     // состав цикла изменился — карточка перечитывает свои данные
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
    applyTarget.value = 0
  }
}

/** старт: один переход с картой решений (слепого автозапуска нет — change 5) */
async function applyStart() {
  if (!props.transitionName) return
  busy.value = true
  try {
    const map = Object.entries(decisions.value)
      .map(([employee_id, decision]) =>
        ({ employee_id: Number(employee_id), decision }))
    await reviewsApi.applyTransition(props.cycleId, props.transitionName, map)
    toast.add({ severity: 'success',
                summary: `Стадия: ${CYCLE_STAGE_NAMES['self-review']}`, life: 4000 })
    emit('update:visible', false)
    emit('started')
  } catch {
    // причину отказа тостит глобальный канал; карта решений могла устареть —
    // окно перечитывает отчёт и остаётся открытым
    await loadReport()
  } finally { busy.value = false }
}
</script>

<style scoped>
.stale-versions { margin-top: 4px; font-size: 0.82rem; line-height: 1.35; }
.stale-version { display: block; font-weight: 600; }
.deferred-tag { margin-left: 6px; }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; }
.decision-list { display: flex; flex-direction: column; gap: 6px; }
.decision-row { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.decision-label { font-weight: 600; }
.decision-effect { line-height: 1.35; margin: -2px 0 2px 26px; }
.apply-btn { margin-top: 6px; align-self: flex-start; }
</style>

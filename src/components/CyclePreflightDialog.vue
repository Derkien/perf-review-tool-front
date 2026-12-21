<template>
  <!-- Preflight-отчёт ассесментов (change 5): старт сбора ачивок (mode="start",
       карточка цикла) и до-джойн (mode="dojoin", тоже карточка — Н10: управление
       циклом из карточки, дашборд только смотрит) — один диалог. Решение по
       каждому участнику: «Зачесть» / «Запустить» / «Не включать» / «Оповестить»,
       админу — «Закрыть хвост». Старт — одним переходом с картой решений;
       до-джойн — по строке в начатый цикл -->
  <Dialog :visible="visible" modal header="Ассесменты перед стартом ревью"
          :style="{ width: 'min(1060px, 96vw)' }" data-testid="preflight-dialog"
          @update:visible="$emit('update:visible', $event)">
    <p class="muted small" style="margin-top:0">
      По каждому участнику — находки (хвосты, свежие результаты, дубли) и ваше
      решение. «Зачесть» — свежий результат используется без переоценки;
      «Запустить» — сессия с целью «перф-ревью»; «Не включать» — сотрудник не
      входит в стартный состав (остаётся в отчёте с пометкой «отложен» —
      до-джойном возвращается решением «Зачесть» или «Запустить»);
      «Оповестить» — уведомление о хвосте.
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
    <AppTable v-else :value="filteredRows" size="small" data-testid="preflight-table"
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
          <Tag v-if="r.deferred" value="отложен" severity="secondary" class="deferred-tag"
               v-tooltip.top="'«Не включать сейчас»: вне состава цикла; решение до-джойном возвращает его в цикл'" />
        </template>
      </Column>
      <Column header="Находки" style="min-width: 340px">
        <template #body="{ data: r }">
          <Tag v-for="s in r.open_sessions" :key="s.session_id"
               :value="`${s.status === 'pending_approval' ? 'на утверждении' : 'открыта'}: ${s.goal}${s.age_days != null ? `, ${s.age_days} дн.` : ''}`"
               :severity="s.urgent ? 'danger' : 'warn'"
               v-tooltip.top="s.urgent ? 'Снапшот сессии — устаревшая версия схемы'
                 : (s.status === 'pending_approval'
                   ? 'Ждёт утверждения — новая сессия не запускается, пока эта не закрыта'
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
               v-tooltip.top="'Открытые задания ассесмента, созданные вне этого цикла: закройте хвосты или запустите сессию в цикле; задания этого цикла дублями не считаются'" />
          <Tag v-for="f in r.fresh_sessions" :key="f.session_id"
               :value="`свежая: ${f.goal} (${f.closed_at})`" severity="success"
               v-tooltip.top="freshTip(f)" />
          <span v-if="r.min_period_blocked || r.no_assessor_types?.length"
                class="muted small" data-testid="launch-blocked-reason">
            запуск недоступен: {{ launchBlockReason(r) }}
          </span>
          <span v-if="!r.open_sessions.length && !r.fresh_sessions.length
                       && !r.min_period_blocked && !r.no_assessor_types?.length"
                class="muted small">ассесментов нет</span>
        </template>
      </Column>
      <Column header="Решение">
        <template #body="{ data: r }">
          <SelectButton v-model="decisions[r.employee_id]"
                        :options="decisionOptions(r)" option-label="label"
                        option-value="value" size="small"
                        :data-testid="`preflight-decision-${r.employee_id}`" />
          <Button v-if="mode === 'dojoin'" icon="pi pi-user-plus" text rounded size="small"
                  severity="success" aria-label="Применить решение"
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
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { reviewsApi } from '../api/endpoints'
import { CYCLE_STAGE_NAMES } from '../domain/cycle'
import { roleLabel } from '../domain/roles'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

type PreflightRow = Awaited<ReturnType<typeof reviewsApi.competencyPreflight>>['rows'][number]

const props = defineProps<{
  cycleId: number
  /** start — переход стадии картой решений; dojoin — применение по строке в начатый цикл */
  mode: 'start' | 'dojoin'
  /** имя перехода для mode="start" (preflight сопровождает только start_self_review) */
  transitionName?: string
  visible: boolean
}>()
const emit = defineEmits<{ (e: 'update:visible', v: boolean): void; (e: 'started'): void;
                           (e: 'applied'): void }>()

const toast = useToast()
const auth = useAuth()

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

function decisionOptions(r: PreflightRow) {
  const opts = [
    { label: 'Зачесть', value: 'accept' },
    { label: 'Не включать', value: 'exclude' },
    { label: 'Оповестить', value: 'notify' },
  ]
  // «Запустить» недоступен при открытой сессии (гейт: одна открытая на
  // сотрудника — сначала force_close), при неистёкшем мин-периоде и когда по
  // типу нет исполнителя оценки (гейт покрытия — 422): ответственный не назначен,
  // не может оценивать или это сам сотрудник
  if (!r.open_sessions.length && !r.min_period_blocked && !r.no_assessor_types?.length) {
    opts.splice(1, 0, { label: 'Запустить', value: 'run' })
  }
  if (auth.me?.role === 'admin') opts.push({ label: 'Закрыть хвост', value: 'force_close' })
  return opts
}

/** почему «Запустить» нет в решениях строки — те же гейты, что на бэке */
function launchBlockReason(r: PreflightRow): string {
  return [
    r.min_period_blocked ? 'не истёк минимальный период между запусками' : '',
    r.no_assessor_types?.length
      ? `нет исполнителя оценки по типу: ${r.no_assessor_types.join(', ')}` : '',
  ].filter(Boolean).join('; ')
}
/** свежий результат: чем подтверждена полнота сторон */
function freshTip(f: PreflightRow['fresh_sessions'][number]): string {
  const side = (name: string, s?: { covered: number; total: number }) =>
    s ? `${name} ${s.covered} из ${s.total}` : ''
  return [
    'Обе стороны закрыты реальной оценкой в пределах окна свежести — кандидат на зачёт без переоценки',
    side('самооценка', f.sides?.self), side('руководитель', f.sides?.manager),
  ].filter(Boolean).join(' · ')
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
      return [r.employee_id,
        props.mode === 'dojoin' && kept && decisionOptions(r).some((o) => o.value === kept) ? kept : r.suggested]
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

/** до-джойн: решение применяется одному в начатый цикл, отчёт перечитывается */
async function applyDoJoin(r: PreflightRow) {
  const decision = decisions.value[r.employee_id]
  if (!decision) return
  applyTarget.value = r.employee_id
  busy.value = true
  try {
    await reviewsApi.preflightApply(props.cycleId, r.employee_id, decision)
    toast.add({ severity: 'success',
                summary: `Решение применено (${decision})`, life: 4000 })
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
</style>

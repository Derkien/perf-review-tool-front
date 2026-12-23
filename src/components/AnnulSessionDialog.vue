<template>
  <!-- Аннулирование сессий: одна модалка для реестра (ids выбранных / filter) и
       карточки сотрудника (ids=[id]). Числа — главным, имена — проверка «те ли
       люди» (до пяти на группу, свыше — ссылкой на «Сотрудников»); последствия —
       словами пользователя; причина — из справочника. Одно действие для любых
       сессий: аннулирование отменяет и результат завершённой; защита от ошибки —
       повторным «точно?», а не галочкой-режимом. -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '640px', maxWidth: '94vw' }" data-testid="annul-dialog">
    <p v-if="loading" class="state muted" data-testid="annul-preview-loading">Загрузка состава…</p>

    <div v-else-if="preview" class="annul-body">
      <!-- состав — числами и именами, когда сессий несколько; одна уже названа в заголовке -->
      <section v-if="!single">
        <p class="eyebrow">Кого затронет</p>
        <div class="impact" data-testid="annul-impact">
          <div class="impact-tile">
            <b data-testid="annul-count-sessions">{{ total }}</b>
            <span>{{ sessionsWord(total) }}</span>
          </div>
          <div class="impact-tile">
            <b data-testid="annul-count-employees">{{ preview.employees }}</b>
            <span>{{ employeesWord(preview.employees) }}</span>
          </div>
          <div v-if="preview.results.count" class="impact-tile impact-price">
            <b>{{ preview.results.employees }}</b>
            <span>понадобится переоценка</span>
          </div>
        </div>
        <ul class="who" data-testid="annul-who">
          <li v-if="preview.active.count">в работе / на утверждении: {{ preview.active.count }} —
            {{ preview.active.names.join(', ') }}</li>
          <li v-if="preview.results.count">завершённые: {{ preview.results.count }} —
            {{ preview.results.names.join(', ') }}</li>
        </ul>
        <p v-if="moreEmployees" class="who-more" data-testid="annul-who-more">
          и ещё <b>{{ moreEmployees }} {{ employeesWord(moreEmployees) }}</b>
          <a :href="allLink" target="_blank" rel="noopener" class="who-link"
             data-testid="annul-who-link">показать всех в «Сотрудниках»</a>
        </p>
      </section>

      <!-- последствия — словами; числа, которые стоит изучить до решения, — ссылками
           в соседней вкладке (диалог не закрывается) -->
      <section>
        <p class="eyebrow">Что будет</p>
        <ul class="effects">
          <li v-if="preview.active.count"><i class="pi pi-ban" />
            <span>работа над сессией прекращается,
              <a v-if="preview.open_tasks" :href="tasksLink" target="_blank" rel="noopener"
                 class="study" data-testid="annul-tasks-link">открытые задания ({{ preview.open_tasks }}) <i class="pi pi-external-link" /></a>
              <template v-else>открытых заданий нет</template>
              <template v-if="preview.open_tasks"> отменяются</template>;</span></li>
          <li><i class="pi pi-eye-slash" />
            <span>оценки не учитываются — в радаре сотрудника и в «Покрытии схем» этой
              сессии не будет;</span></li>
          <li v-if="preview.results.count" data-testid="annul-results-note"><i class="pi pi-history" />
            <span>сейчас оценки засчитаны — после аннулирования
              <b>{{ employeesTo(preview.results.employees) }}</b> понадобится переоценка;</span></li>
          <li><i class="pi pi-bell" />
            <span><a v-if="notifiedCount" :href="notifiedLink" target="_blank" rel="noopener"
                    class="study" data-testid="annul-notified-link">участники ({{ notifiedCount }}) <i class="pi pi-external-link" /></a>
              <template v-else>участники</template> получат уведомление с причиной;</span></li>
          <!-- одна сессия: оценки, которые перестанут учитываться, — посмотреть в карточке -->
          <li><i class="pi pi-eye" />
            <span>сами оценки сохранятся —
              <a v-if="marksLink" :href="marksLink" target="_blank" rel="noopener"
                 class="study" data-testid="annul-marks-link">их можно посмотреть <i class="pi pi-external-link" /></a>
              <template v-else>их можно посмотреть</template>.</span></li>
        </ul>
      </section>

      <section class="form">
        <p class="eyebrow">Почему</p>
        <div class="field">
          <label class="field-label" for="annul-reason">
            Причина <b class="req">*</b> <span class="muted">— из справочника</span>
          </label>
          <!-- опции — строки-значения справочника: без option-label/option-value -->
          <Select v-model="reason" input-id="annul-reason" :options="reasonOptions"
                  placeholder="Выберите причину" class="w100" data-testid="annul-reason" />
        </div>
        <label class="field">
          <span class="field-label">Комментарий <span class="muted">— необязательно</span>
            <span class="muted small counter">{{ comment.length }} / {{ COMMENT_MAX }}</span></span>
          <Textarea v-model="comment" rows="2" :maxlength="COMMENT_MAX" class="w100"
                    data-testid="annul-comment" aria-label="Комментарий к аннулированию"
                    placeholder="Например: запущена не тому сотруднику — ему запускаем отдельно" />
        </label>
        <!-- ссылка на активную версию — вне label: клик по ней не переключает галочку -->
        <div class="chk">
          <label for="annul-relaunch" class="chk-label">
            <Checkbox v-model="relaunch" binary input-id="annul-relaunch" data-testid="annul-relaunch" />
            <span>Перезапустить по активной версии</span>
          </label>
          <a :href="versionLink" target="_blank" rel="noopener" class="who-link"
             data-testid="annul-version-link">какая версия активна <i class="pi pi-external-link" /></a>
          <i class="pi pi-info-circle muted" data-testid="annul-relaunch-hint"
             v-tooltip.top="{ value: 'Сразу запустить сотрудникам новые сессии\n\nПо активной версии — с прежней целью и утверждающим\n\nОтказ запуска не отменит аннулирование', class: 'tip-wide' }" />
        </div>
      </section>
    </div>

    <p v-else class="state state-error" data-testid="annul-preview-error">
      Состав не загрузился — закройте окно и откройте снова.
    </p>

    <template #footer>
      <Button label="Отмена" text @click="visible = false" />
      <Button label="Аннулировать" severity="danger" :loading="busy"
              :disabled="!canConfirm" data-testid="annul-confirm" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import { adminSessionsApi, dictionariesApi, type AnnulPreview, type AnnulSelection } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { employeesWord, plural, sessionsWord } from '../domain/plural'

const props = defineProps<{ selection: AnnulSelection }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ annulled: [] }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const router = useRouter()

/** справочник причин аннулирования — код-зарегистрированный в беке (DictCode) */
const REASON_DICT = 'session-annul-reason'
const COMMENT_MAX = 500
const loading = ref(false)
const busy = ref(false)
const preview = ref<AnnulPreview | null>(null)
const reasonOptions = ref<string[]>([])
const reason = ref<string>('')
const comment = ref('')
const relaunch = ref(false)

const total = computed(() =>
  preview.value ? preview.value.active.count + preview.value.results.count : 0)
/** состояния сессии, которые аннулирование затрагивает (уже отменённая и уже
 *  аннулированная пропускаются) */
const AFFECTED = ['open', 'pending_approval', 'completed', 'approved', 'expired']
/** одна затронутая сессия — диалог называет её в заголовке: номер, сотрудник и дата
 *  создания (диалог может провисеть долго — сессия не должна забываться) */
const single = computed(() => {
  const p = preview.value
  if (!p || total.value !== 1) return null
  return p.sessions.find((s) => AFFECTED.includes(s.status)) ?? null
})
const header = computed(() => {
  const s = single.value
  if (!s) return `Аннулировать сессии${preview.value ? ` (${total.value})` : ''}`
  const created = s.created_at ? new Date(s.created_at).toLocaleDateString('ru-RU') : ''
  return `Аннулировать сессию #${s.id}${s.employee_name ? ` — ${s.employee_name}` : ''}`
    + `${created ? `, от ${created}` : ''}`
})
/** ссылки-«изучить» до решения — в соседней вкладке, диалог не закрывают
 *  (openspec: annul-dialog-context): задания этих сессий — в реестре заданий,
 *  кто получит уведомление, — в «Сотрудниках», активная версия — на странице матриц */
const affectedIds = computed(() => (preview.value?.sessions ?? [])
  .filter((s) => AFFECTED.includes(s.status)).map((s) => s.id))
const tasksLink = computed(() => router.resolve({
  path: '/admin/assignments', query: { session_ids: affectedIds.value.join(',') } }).href)
const notifiedCount = computed(() => preview.value?.notified_employee_ids.length ?? 0)
const notifiedLink = computed(() => router.resolve({
  path: '/staff', query: { ids: (preview.value?.notified_employee_ids ?? []).join(',') } }).href)
const versionLink = computed(() => router.resolve({ path: '/admin/schemas' }).href)
/** оценки одной сессии — в карточке сотрудника, блок этой сессии */
const marksLink = computed(() => {
  const s = single.value
  return s ? router.resolve({ path: `/staff/${s.employee_id}`, query: { session: String(s.id) } }).href : ''
})
/** имена бэк отдаёт до пяти на группу; остальные — числом и ссылкой на полный список */
const moreEmployees = computed(() => preview.value
  ? Math.max(0, preview.value.employees - preview.value.active.names.length
             - preview.value.results.names.length)
  : 0)
/** полный список затронутых — страница «Сотрудников» с состоянием в адресе */
const allLink = computed(() => router.resolve({
  path: '/staff', query: { ids: (preview.value?.employee_ids ?? []).join(',') },
}).href)
const canConfirm = computed(() => !!reason.value)

/** 1 сотруднику / 2 сотрудникам / 5 сотрудникам */
function employeesTo(n: number): string {
  return `${n} ${plural(n, 'сотруднику', 'сотрудникам', 'сотрудникам')}`
}

watch(visible, (open) => {
  if (!open) return
  // сброс состояния прошлого открытия до запроса — никаких старых имён
  preview.value = null
  reasonOptions.value = []
  reason.value = ''
  comment.value = ''
  relaunch.value = false
  loading.value = true
  Promise.all([adminSessionsApi.annulPreview(props.selection),
               dictionariesApi.items(REASON_DICT)])
    .then(([p, dict]) => {
      preview.value = p
      reasonOptions.value = dict.map((d) => d.value)
    })
    .catch(() => { /* ошибку уже показал raise; окно остаётся в состоянии загрузки → ниже */ })
    .finally(() => { loading.value = false })
})

async function submit() {
  if (!canConfirm.value || !preview.value) return
  // в выборке есть завершённые — их результат перестанет учитываться,
  // необратимо: повторное подтверждение называет цену (число переоценок)
  if (preview.value.results.count) {
    const ok = await confirmDialog.ask({
      header: 'Точно аннулировать?',
      message: 'Оценки завершённых сессий перестанут учитываться: '
        + `${employeesTo(preview.value.results.employees)} понадобится переоценка. `
        + 'Отменить аннулирование будет нельзя.',
      okLabel: 'Аннулировать', danger: true,
    })
    if (ok === null) return
  }
  busy.value = true
  try {
    const res = await adminSessionsApi.annul({
      ...props.selection, reason: reason.value, comment: comment.value.trim(),
      relaunch: relaunch.value,
    })
    toast.add({ severity: 'success', life: 5000,
      summary: `Аннулировано: ${res.annulled.length} · пропущено: ${res.skipped.length}`
        + (res.relaunched.length ? ` · перезапущено: ${res.relaunched.length}` : '') })
    // shortcut: отказы перезапуска перечислены в тосте целиком — на массовой выборке тост длинный;
    // причины больше нигде не сохраняются, свернуть — потерять их. Апгрейд (первые три + «ещё N»,
    // полный список — в реестре или аудите), когда массовая аннуляция станет регулярной операцией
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
.annul-body { display: flex; flex-direction: column; gap: 20px; }
/* названия зон: мелкие, разреженные — структура читается до текста */
.eyebrow { margin: 0 0 8px; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--t-text-subtle); }
/* числа — главный смысл массового действия; цена (переоценка) — единственный
   цветной акцент модалки */
.impact { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.impact-tile { display: flex; align-items: baseline; gap: 8px; padding: 10px 14px;
  background: var(--t-surface-alt); border: 1px solid var(--t-border); border-radius: 10px; }
.impact-tile b { font-size: 1.5rem; font-weight: 650; line-height: 1.1;
  font-variant-numeric: tabular-nums; color: var(--t-text); }
.impact-tile span { font-size: 0.85rem; color: var(--t-text-muted); }
.impact-price { background: var(--t-warn-tint); border-color: var(--t-warn-band-2); }
.impact-price b { color: var(--t-warn); }
.who { margin: 10px 0 0; padding-left: 18px; font-size: 0.85rem; color: var(--t-text-3);
  line-height: 1.5; }
.who-more { margin: 2px 0 0; font-size: 0.85rem; color: var(--t-text-muted); }
.who-link { color: var(--t-primary); margin-left: 6px; }
/* значок «в соседней вкладке» — на базовой линии текста ссылки, а не «подпрыгнувший»
   (приёмка 16.12: верстка) */
.who-link i, .study i { font-size: .8rem; vertical-align: baseline; margin-left: 3px; line-height: 1; }
.study { color: var(--t-primary); }
.effects { --eff-fs: 0.875rem; --eff-lh: 1.45;
  list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column;
  gap: 6px; font-size: var(--eff-fs); color: var(--t-text-2); }
/* значок строки — бокс высотой ровно в одну строку текста (font-size списка ×
   line-height: 0.875rem × 1.45 = 1.26875rem), глиф отцентрирован в боксе, li —
   flex-start: верх бокса значка совпадает с верхом бокса первой строки, равные
   высоты дают совпадение центров при любых метриках шрифта и переносе строк
   (приёмка 16.12: значок «подпрыгивал» над текстом). Только прямой потомок
   строки: значки ссылок внутри текста не трогает */
.effects li { display: flex; align-items: flex-start; gap: 10px;
  line-height: var(--eff-lh); }
.effects > li > i { flex-shrink: 0; display: inline-flex; align-items: center;
  justify-content: center; width: 1rem; height: calc(var(--eff-fs) * var(--eff-lh));
  font-size: 0.9rem; color: var(--t-text-subtle); }
.form { display: flex; flex-direction: column; gap: 16px; padding-top: 18px;
  border-top: 1px solid var(--t-border); }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.field-label .muted { font-weight: 400; }
.counter { margin-left: auto; }
.req { color: var(--t-danger); }
.chk { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 0.85rem; }
.chk-label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.chk .who-link { margin-left: 0; }
.w100 { width: 100%; }
.state { margin: 0; font-size: 0.85rem; }
.state-error { color: var(--t-warn); }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>

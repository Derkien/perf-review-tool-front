<template>
  <div class="page">
    <h1>Моё ревью
      <i class="pi pi-info-circle muted guide-i" v-tooltip.top="'Правила оценки'"
         @click="guideVisible = true" />
    </h1>

    <template v-if="cycle">
      <!-- сбор не начат (сервер закрыл форму closed_reason): заглушка вместо пустой
           формы — что происходит, когда здесь появится анкета (К5, приказ 22.12) -->
      <Card v-if="closedReason" data-testid="my-review-closed">
        <template #title>Ревью ещё не началось</template>
        <template #content>
          <p style="margin-top:0">{{ closedReason }}</p>
          <p class="muted" style="margin:6px 0">
            Анкета появится здесь, когда цикл перейдёт на сбор ачивок<template v-if="collectDeadline"> — срок стадии: до {{ collectDeadline }}</template>.
            О старте придёт задание в разделе «Оценки».
          </p>
          <router-link v-if="cycleCardLink" :to="cycleCardLink" class="ulink"
                       data-testid="my-review-cycle-link">Карточка цикла →</router-link>
        </template>
      </Card>

      <template v-else>
      <!-- анкета возвращена руководителем: что доработать — до повторной отправки
           (change self-review-acceptance); дата — в поясе пользователя -->
      <Message v-if="returned" severity="warn" data-testid="my-review-returned" class="returned-banner">
        <div class="returned-body">
          <b>Возвращено на доработку руководителем · {{ returnedAtLabel }}</b>
          <p class="returned-comment">{{ returnComment }}</p>
        </div>
      </Message>

      <!-- БЛОК 1: достижения -->
      <Card>
        <template #title>1. Достижения ({{ achievements.length }}/{{ limits.self_max_ach }})</template>
        <template #content>
          <Message v-if="status === 'submitted'" severity="success" data-testid="my-review-submitted">
            Отправлена · ждёт решения руководителя
          </Message>
          <Message v-else-if="status === 'accepted'" severity="success" data-testid="my-review-accepted">
            Принята руководителем
          </Message>
          <AchievementEditor v-else v-model="achievements" :limits="limits" />
          <p v-if="editable" class="muted small" style="margin-bottom:0">
            Хорошее достижение: что сделал + измеримый результат + польза бизнесу.
            Пример: «Ускорил прогоны на 20% — прогон сократился с 75 до 15 минут».
          </p>
        </template>
      </Card>

      <!-- БЛОК 2: пиры — итоговый набор виден всегда, у отправленной и принятой тоже
           (долг 6, приказ 22.12 «ну так делай епта, что значит не показывает»);
           правит его диалог пиров: он знает про базу/цикл и замки руководителя -->
      <Card id="peers-card" style="margin-top: 14px">
        <template #title>2. Кому уйдёт анкета</template>
        <template #content>
          <Message v-if="noProfile" severity="warn">
            Ваш email не связан с профилем сотрудника — выберите пиров не получится.
            Обратитесь к администратору.
          </Message>
          <template v-else>
            <div class="chips" data-testid="my-review-peers">
              <Tag v-for="p in peers" :key="p.id" :value="p.name"
                   :severity="p.locked ? 'info' : 'success'" class="chip"
                   :icon="p.locked ? 'pi pi-lock' : undefined"
                   v-tooltip.top="p.locked ? { value: 'Поставил руководитель или обязателен из команды\n\nСнять нельзя', class: 'tip-wide' } : ''" />
              <span v-if="!peers.length" class="muted">
                пиров пока нет — выберите хотя бы одного, без них анкету не отправить
              </span>
            </div>
            <p class="muted small" style="margin-bottom:0">
              Замок — пира поставил руководитель или он обязателен из команды: снять его нельзя.
            </p>
            <Button v-if="editable && meEmployeeId != null" label="Изменить" icon="pi pi-pencil"
                    text size="small" severity="secondary" data-testid="my-review-edit-peers"
                    @click="peersDialog = true" />
          </template>
        </template>
      </Card>

      <!-- БЛОК 3: действия — только у редактируемой анкеты: у отправленной и
           принятой действий нет, пустой блок не показываем (состояние названо в блоке 1) -->
      <Card v-if="editable" style="margin-top: 14px">
        <template #title>3. Действия</template>
        <template #content>
          <!-- анкета без пиров не уходит (приказ 22.12: «какого лысого… пустая анкета
               без единого пира отправилась»): сервер назвал причины — показываем и
               держим кнопку, 422 в обход клиента тостит глобальный канал -->
          <div v-if="!canSubmit" class="blockers" data-testid="my-review-blockers">
            <p class="muted small" style="margin:0 0 4px">Отправить нельзя:</p>
            <ul class="muted small blocker-list">
              <li v-for="b in submitBlockers" :key="b">{{ b }}</li>
            </ul>
            <Button label="Выбрать пиров" link size="small" data-testid="my-review-choose-peers"
                    @click="peersDialog = true" />
          </div>
          <div class="actions-row">
            <Button label="Сохранить черновик" severity="secondary" :disabled="!dirty"
                    :loading="busy" @click="saveDraft" />
            <!-- после возврата — та же отправка, другим словом (change
                 self-review-acceptance); метка возврата снимается на сервере -->
            <Button v-if="returned" label="Отправить снова" data-testid="my-review-resubmit"
                    :disabled="!canSubmit" :loading="busy" @click="confirmVisible = true" />
            <Button v-else label="Отправить" data-testid="my-review-submit"
                    :disabled="!canSubmit" :loading="busy" @click="confirmVisible = true" />
            <span v-if="dirty" class="muted small">есть несохранённые изменения</span>
          </div>
        </template>
      </Card>
      </template>
    </template>

    <Message v-else severity="warn">Активного цикла ревью нет — здесь появится форма, когда цикл запустится.</Message>

    <!-- гайд -->
    <Dialog v-model:visible="guideVisible" modal header="Гайд: как формулировать достижения" style="width: 640px">
      <div class="guide">
        <p><b>Хорошее достижение отвечает на три вопроса:</b> что сделал? какой результат? какую пользу принесло бизнесу?</p>
        <p><b>Хорошо:</b> «Ускорил мобильные прогоны на 20% за счёт рефакторинга — прогон сократился с 75 до 15 минут».</p>
        <p><b>Плохо:</b> «Участвовал в разработке», «Помогал команде» — без метрик и результата.</p>
        <p><b>Шкала самооценки:</b></p>
        <ul>
          <li>A — превосходит ожидания</li>
          <li>B — выше ожиданий</li>
          <li>C — соответствует ожиданиям</li>
          <li>D — ниже ожиданий</li>
          <li>E — не соответствует ожиданиям</li>
        </ul>
        <p class="muted">Чек-лист: есть цифры? понятна бизнес-ценность? ≤{{ limits.self_max_chars }} символов? личный вклад («я», не «мы»)? нет дублей?</p>
      </div>
    </Dialog>

    <!-- подтверждение отправки -->
    <Dialog v-model:visible="confirmVisible" modal header="Отправить селф-ревью?" style="width: 460px">
      <p>После отправки пиры увидят ваши достижения. Изменения до старта пир-ревью — свободно,
        после — только через запрос руководителю.</p>
      <div class="actions-row" style="justify-content:flex-end">
        <Button label="Отмена" severity="secondary" size="small" @click="confirmVisible = false" />
        <Button label="Да, отправить" size="small" :loading="busy" @click="submit" />
      </div>
    </Dialog>

    <!-- один редактор пиров: область (база / цикл) и замки — внутри диалога;
         после сохранения перечитываем набор и причины блокировки отправки -->
    <PeerEditDialog v-if="peersDialog && meEmployeeId != null"
                    :employee-id="meEmployeeId" :employee-name="auth.me?.full_name || 'Я'"
                    :cycle-id="cycle?.id ?? null"
                    @close="peersDialog = false" @saved="reloadMine" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import AchievementEditor from '../components/AchievementEditor.vue'
import PeerEditDialog from '../components/PeerEditDialog.vue'
import { cycleLaunchApi, reviewsApi } from '../api/endpoints'
import { useRoute } from 'vue-router'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const toast = useToast()
const route = useRoute()
const auth = useAuth()
const cycle = ref<any>(null)
const achievements = ref<any[]>([])
const status = ref('empty')
const limits = ref<any>({ self_min_ach: 2, self_max_ach: 4, self_max_chars: 300, peers_min: 3, peers_max: 8 })
/** итоговый набор пиров — с mySelf: виден и у отправленной/принятой анкеты */
const peers = ref<{ id: number; name: string; locked: boolean }[]>([])
const busy = ref(false)
const dirty = ref(false)
const guideVisible = ref(false)
const confirmVisible = ref(false)
const noProfile = ref(false)
// анкета возвращена руководителем (change self-review-acceptance): комментарий и
// момент возврата приходят с mySelf и живут до повторной отправки (снимает сервер)
const returnComment = ref<string | null>(null)
const returnedAt = ref<string | null>(null)
const returned = computed(() => status.value === 'draft' && !!returnComment.value)
const returnedAtLabel = computed(() =>
  returnedAt.value ? new Date(returnedAt.value).toLocaleString('ru-RU') : '')
/** правится сотрудником: черновик (в т.ч. возвращённый) и прежний поток правки;
 *  отправлена / принята — только чтение */
const editable = computed(() => !['submitted', 'accepted'].includes(status.value))
// отправку гейтит сервер: причин нет — можно; решает он же и 422 при обходе клиента
const submitBlockers = ref<string[]>([])
const canSubmit = computed(() => submitBlockers.value.length === 0)
// сбор не начат: сервер закрыл форму с причиной — вместо формы заглушка
const closedReason = ref<string | null>(null)
// срок стадии сбора ачивок — из данных цикла, если задан
const collectDeadline = computed(() => {
  const d = cycle.value?.stage_deadlines?.['self-review'] as string | undefined
  if (!d) return ''
  return new Date(`${d}T00:00:00`).toLocaleDateString('ru-RU')
})
// карточка цикла — запуску с этим циклом; запрос только с правом управления (Ф2)
const cycleCardLink = ref<string | null>(null)
// диалог пиров — один редактор набора (область база/цикл и замки — внутри него)
const peersDialog = ref(false)
const meEmployeeId = computed(() => auth.me?.employee_id ?? null)

function markDirty() { dirty.value = true }

watch(achievements, markDirty, { deep: true })

function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value && status.value !== 'submitted') {
    e.preventDefault()
    e.returnValue = 'Есть несохранённые изменения — сохранить черновик перед уходом?'
  }
}

/** применяет ответ /reviews/self/mine к форме (общая для первой загрузки и
 *  перечитывания после правки пиров в диалоге) */
function applyMine(mine: Awaited<ReturnType<typeof reviewsApi.mySelf>>) {
  status.value = mine.status
  noProfile.value = mine.status === 'no-profile'
  returnComment.value = mine.return_comment ?? null
  returnedAt.value = mine.returned_at ?? null
  peers.value = mine.peers ?? []
  submitBlockers.value = mine.submit_blockers ?? []
  closedReason.value = mine.closed_reason ?? null
  if (mine.achievements?.length) achievements.value = mine.achievements
  else achievements.value = [{ text: '', self_rating: null }, { text: '', self_rating: null }]
}

/** анкета цикла из адреса (?cycle_id= — задание хаба, ссылка из уведомления), иначе —
 *  текущий открытый: без этого анкета возвращённого цикла не открывалась */
async function loadCycle() {
  const seq = ++loadSeq
  const cycles = await reviewsApi.cycles()
  if (seq !== loadSeq) return
  const wanted = Number(route?.query?.cycle_id)
  cycle.value = cycles.find((c: any) => c.id === wanted)
    || cycles.find((c: any) => !['closed', 'imported'].includes(c.stage)) || null
  if (!cycle.value) return
  const mine = await reviewsApi.mySelf(cycle.value.id)
  if (seq !== loadSeq) return
  applyMine(mine)
  // ссылка на карточку цикла — тем, кто управляет циклами (Ф2: право раньше запроса)
  if (auth.can('ROLE_C_CYCLE')) {
    // все запуски, без состояния рабочего списка (Т12): ссылку на карточку нужно найти
    // и для завершённого цикла
    cycleLaunchApi.list('all')
      .then(({ items }) => {
        if (seq !== loadSeq) return
        const launch = items.find((l) => l.cycle_id === cycle.value?.id)
        cycleCardLink.value = launch ? `/admin/cycle-launch/${launch.id}` : '/admin/cycle-launch'
      })
      .catch(() => { cycleCardLink.value = null })
  }
  // данные загрузились — сбрасываем dirty, зафиксировав чистое состояние
  setTimeout(() => { dirty.value = false }, 0)
}

/** перечитывает анкету после правки пиров в диалоге: набор, замки и причины
 *  блокировки отправки приходят с сервера */
async function reloadMine() {
  if (!cycle.value) return
  const seq = ++loadSeq
  try {
    const mine = await reviewsApi.mySelf(cycle.value.id)
    if (seq !== loadSeq) return
    applyMine(mine)
  } catch { /* raise уже показал ошибку */ }
}

/** побеждает последний запрос: форма перечитывается и при смене адреса — ответы
 *  прежнего цикла не должны затирать анкету нового */
let loadSeq = 0

onMounted(async () => {
  window.addEventListener('beforeunload', beforeUnload)
  limits.value = await reviewsApi.publicSettings()
  await loadCycle()
})

// ссылка на анкету другого цикла (хаб, уведомление — с ?cycle_id=) на уже открытой
// форме: роутер меняет адрес без перемонтирования — форма перечитывает цикл, иначе
// правка уходит в прежний
watch(() => route?.query?.cycle_id, (id) => {
  if (Number(id) !== cycle.value?.id) void loadCycle()
})

onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

async function saveDraft() {
  busy.value = true
  try {
    const r = await reviewsApi.saveSelf({
      cycle_id: cycle.value.id, achievements: achievements.value, submit: false,
    })
    status.value = r.status
    dirty.value = false
    toast.add({  severity: 'success', summary: 'Черновик сохранён', life: 4000 })
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем; форма с введённым текстом
  } finally { busy.value = false }
}

async function submit() {
  busy.value = true
  try {
    // пиры уже сохранены диалогом (PUT выбора), отправка несёт только текст —
    // состав пиров проверяет сервер (422 без пиров — глобальный тост, форма остаётся)
    const r = await reviewsApi.saveSelf({
      cycle_id: cycle.value.id, achievements: achievements.value, submit: true,
    })
    status.value = r.status
    // баннер возврата снимается отправкой (метку чистит сервер) — и уходит сразу
    returnComment.value = null
    returnedAt.value = null
    dirty.value = false
    confirmVisible.value = false
    toast.add({  severity: 'success', summary: 'Отправлено', life: 4000 })
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем; форма с введённым текстом
    confirmVisible.value = false
  } finally { busy.value = false }
}
</script>

<style scoped>
.guide-i { cursor: pointer; margin-left: 8px; font-size: 1rem; }
/* баннер возврата: тело с отступом от краёв подложки (К2) */
.returned-banner { margin-bottom: 14px; }
.returned-body p { margin: 6px 0 0; white-space: pre-wrap; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border-radius: 12px; }
.blockers { margin-bottom: 10px; }
.blocker-list { margin: 0 0 8px; padding-left: 18px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.w100 { width: 100%; box-sizing: border-box; }
.actions-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.small { font-size: 0.8rem; }
.guide p { margin: 8px 0; }
.guide ul { margin: 6px 0 6px 18px; padding: 0; }
</style>

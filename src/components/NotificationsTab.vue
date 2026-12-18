<template>
  <!-- Раздел «Уведомления» (change notifications-admin-registry): каталог видов —
       что, когда и кому отправляет система; вид выключается здесь же (право
       настроек): выключенный не приходит никому, «не отправлено» остаётся в «Логе
       рассылки». Ниже — реестр уведомлений всех пользователей (только чтение).
       Панели — единый вид журналов (02-TABLES §«Журналы»): шапка, затем таблица
       с фильтрами в своём блоке -->
  <div>
    <section class="journal">
      <div class="journal-head">
        <div>
          <h2 class="journal-title">Виды уведомлений</h2>
          <p class="muted small journal-note" data-testid="kinds-note">
            Что, когда и кому отправляет система. Каналы доставки: {{ channelsText }}.
            Выключенный вид не приходит никому — в «Логе рассылки» остаётся строка
            «не отправлено: вид выключен».
          </p>
        </div>
      </div>
      <!-- каталог целиком в памяти: фильтры и сортировка — на клиенте -->
      <AppTable :value="shownKinds" :loading="kindsLoading" :rows="200" size="small" scrollable
                table-testid="notification-kinds" empty-text="Виды не найдены">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="kindQ" placeholder="Поиск: вид, когда, кому" size="small" class="w100"
                       data-testid="filter-kind-q" />
          </span>
          <Select v-model="kindMachine" :options="machineOptions" option-label="label" option-value="value"
                  placeholder="Стейт-машина" size="small" show-clear class="f-field"
                  data-testid="filter-kind-machine" />
        </template>
        <template #quick>
          <FilterChips v-model="kindOff" testid="filter-kind" aria-label="Состояние вида"
                       :options="[{ value: 'off', label: 'Выключены', count: offCount }]" />
        </template>
        <template #actions>
          <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                  aria-label="Обновить" v-tooltip.top="'Обновить'"
                  @click="loadKinds().catch(() => undefined)" />
        </template>
        <Column header="Вид" sortable sort-field="title" style="width: 230px">
          <template #body="{ data: k }">
            <div>{{ k.title }}</div>
            <div class="muted small">{{ k.code }}</div>
          </template>
        </Column>
        <Column field="trigger" header="Когда возникает" sortable style="width: 320px" />
        <Column field="audience" header="Кому" sortable style="width: 230px" />
        <Column field="link" header="Ссылка ведёт" sortable style="width: 180px" />
        <Column header="Стейт-машина" sortable sort-field="machine_title" style="width: 170px">
          <template #body="{ data: k }">
            <router-link v-if="k.machine && machineOpen(k.machine)"
                         :to="`/admin/state-machines/${k.machine}`" class="ulink"
                         :data-testid="`kind-machine-${k.code}`">{{ k.machine_title }}</router-link>
            <!-- страница машины без права цикла закрыта — название остаётся текстом -->
            <span v-else-if="k.machine">{{ k.machine_title }}</span>
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <!-- состояние — действие: колонка закреплена справа, таблица прокручивается -->
        <Column header="Состояние" sortable sort-field="enabled" style="width: 230px"
                frozen align-frozen="right">
          <template #body="{ data: k }">
            <!-- PrimeVue переключает собственное состояние в момент клика — до подтверждения;
                 пересборка по askTick сразу возвращает переключателю истинное состояние -->
            <ToggleSwitch v-if="canManage" :key="`${k.code}:${askTick}`" :model-value="k.enabled"
                          :disabled="busy.has(k.code)"
                          :aria-label="`Вид «${k.title}»: ${k.enabled ? 'включён' : 'выключен'}`"
                          :data-testid="`kind-toggle-${k.code}`"
                          @update:model-value="toggleKind(k)" />
            <Tag v-else :value="k.enabled ? 'включён' : 'выключен'"
                 :severity="k.enabled ? 'success' : 'secondary'"
                 :data-testid="`kind-state-${k.code}`" />
            <div v-if="!k.enabled && k.disabled_at" class="muted small">
              выключил {{ k.disabled_by || '—' }} · {{ when(k.disabled_at) }}
            </div>
          </template>
        </Column>
      </AppTable>
    </section>

    <section class="journal">
      <div class="journal-head">
        <div>
          <h2 class="journal-title">Уведомления</h2>
          <p class="muted small journal-note">
            Уведомления всех пользователей в приложении: получатель, вид, тема, время, прочтение.
            Только чтение.
          </p>
        </div>
      </div>
      <!-- реестр — lazy: страницы и сортировка на сервере; фильтры — по колонкам -->
      <AppTable :value="rows" :loading="loading" size="small" stripedRows scrollable
                table-testid="notifications" empty-text="Уведомлений по фильтру нет"
                lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE" :total-records="total" :total="total"
                :first="(page - 1) * PAGE_SIZE"
                @page="onPage($event.page + 1)"
                removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
                @sort="sort.onSort">
        <template #filters>
          <Select v-model="fKind" :options="kindOptions" option-label="label" option-value="value"
                  placeholder="Вид" size="small" show-clear filter class="f-field wide"
                  data-testid="filter-notification-kind" @update:model-value="reload" />
          <Select v-model="fUser" :options="recipients" option-label="name" option-value="user_id"
                  placeholder="Получатель" size="small" show-clear filter class="f-field"
                  data-testid="filter-recipient" @update:model-value="reload" />
          <!-- формат — как у остальных пикеров системы («yy-mm-dd»: год четырёхзначный;
               «yyyy» в режиме диапазона PrimeVue печатает год дважды) -->
          <DatePicker v-model="period" selection-mode="range" date-format="yy-mm-dd" show-icon show-clear
                      hide-on-range-selection size="small" class="f-field wide" placeholder="Период"
                      input-id="notification-period" data-testid="filter-period"
                      @update:model-value="reload" />
        </template>
        <template #quick>
          <FilterChips :model-value="unreadOnly ? ['unread'] : []" :multiple="false"
                       testid="filter-notification" aria-label="Прочтение"
                       :options="[{ value: 'unread', label: 'Непрочитанные', count: counts.unread }]"
                       @update:model-value="setUnread($event.includes('unread'))" />
        </template>
        <template #actions>
          <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                  aria-label="Обновить" v-tooltip.top="'Обновить'"
                  @click="load().catch(() => undefined)" />
        </template>
        <Column header="Время" sortable sort-field="at" style="width: 150px">
          <template #body="{ data: n }">{{ when(n.created_at, true) }}</template>
        </Column>
        <Column field="recipient" header="Получатель" sortable style="width: 180px" />
        <Column header="Вид" sortable sort-field="event" style="width: 230px">
          <template #body="{ data: n }">
            <div>{{ kindTitle(n.event) }}</div>
            <div class="muted small">{{ n.event }}</div>
          </template>
        </Column>
        <Column field="title" header="Тема" />
        <Column header="Прочитано" sortable sort-field="read" style="width: 116px">
          <template #body="{ data: n }">
            <Tag :value="n.is_read ? 'прочитано' : 'не прочитано'"
                 :severity="n.is_read ? 'secondary' : 'warn'"
                 :data-testid="`notification-read-${n.id}`" />
          </template>
        </Column>
        <!-- куда ведёт уведомление — действием в закреплённой колонке; строка не кнопка -->
        <Column header="Ссылка" style="width: 96px" frozen align-frozen="right">
          <template #body="{ data: n }">
            <router-link v-if="n.url" :to="n.url" class="ulink" v-tooltip.top="n.url"
                         :data-testid="`notification-open-${n.id}`">открыть</router-link>
            <span v-else class="muted">—</span>
          </template>
        </Column>
      </AppTable>
    </section>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
import { adminApi, deliveryApi } from '../api/endpoints'
import type { NotificationKind, NotificationRow } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useServerSort } from '../composables/useServerSort'
import { useAuth } from '../stores/auth'

const auth = useAuth()
const confirmDialog = useAppConfirm()
/** переключатель вида — право настроек системы: вид выключается правкой общей настройки */
const canManage = computed(() => auth.can('ROLE_U_SETTINGS'))

const CHANNEL_TEXT: Record<string, string> = {
  inapp: 'в приложении', log: 'лог сервера', email: 'email', mattermost: 'Mattermost',
}

// --- каталог видов
const channels = ref<string[]>([])
const kinds = ref<NotificationKind[]>([])
const kindsLoading = ref(false)
const kindQ = ref('')
const kindMachine = ref<string | null>(null)
const kindOff = ref<string[]>([])
const busy = ref(new Set<string>())
/** метка пересборки переключателей: PrimeVue ToggleSwitch меняет собственное состояние
 *  до подтверждения — после клика компонент собирается заново с состоянием каталога */
const askTick = ref(0)

const channelsText = computed(() =>
  channels.value.map((c) => CHANNEL_TEXT[c] ?? c).join(', ') || '—')

const baseKinds = computed(() => {
  const q = kindQ.value.trim().toLowerCase()
  return kinds.value.filter((k) =>
    (!kindMachine.value || k.machine === kindMachine.value)
    && (!q || [k.title, k.code, k.trigger, k.audience, k.link]
      .some((s) => s.toLowerCase().includes(q))))
})
/** число плашки — строки под остальными фильтрами, без неё самой */
const offCount = computed(() => baseKinds.value.filter((k) => !k.enabled).length)
const shownKinds = computed(() => (kindOff.value.length
  ? baseKinds.value.filter((k) => !k.enabled) : baseKinds.value))

const machineOptions = computed(() => {
  const titles = new Map<string, string>()
  for (const k of kinds.value) {
    if (k.machine && k.machine_title) titles.set(k.machine, k.machine_title)
  }
  return [...titles].map(([value, label]) => ({ value, label }))
})

/** страница машины цикла — с правом цикла (раздел «Схемы переходов» без него машину прячет) */
const machineOpen = (machine: string) =>
  machine !== 'review_cycle' || auth.canAny('ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE')

async function loadKinds() {
  kindsLoading.value = true
  try {
    const res = await deliveryApi.kinds()
    channels.value = res.channels
    kinds.value = res.kinds
  } finally {
    kindsLoading.value = false
  }
}

async function toggleKind(k: NotificationKind) {
  askTick.value++
  const turningOff = k.enabled
  const ok = await confirmDialog.ask({
    header: turningOff ? 'Выключить уведомление?' : 'Включить уведомление?',
    message: turningOff
      ? `Вид: ${k.title}\nПерестанет приходить: ${k.audience}\n\n`
        + 'Событие продолжит наступать: в «Логе рассылки» останется строка «не отправлено: '
        + 'вид выключен». Включить обратно можно здесь же.'
      : `Вид: ${k.title}\nСнова будет приходить: ${k.audience}`,
    okLabel: turningOff ? 'Выключить' : 'Включить',
    danger: turningOff,
  })
  // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  // настройка хранит весь список выключенных видов — правка уходит точным списком
  const off = kinds.value
    .filter((x) => (x.code === k.code ? turningOff : !x.enabled)).map((x) => x.code)
  busy.value.add(k.code)
  try {
    await adminApi.putSettings({ notifications_disabled: off })
    await loadKinds()
  } catch { /* raise уже показал */ } finally {
    busy.value.delete(k.code)
  }
}

// --- реестр уведомлений
const PAGE_SIZE = 50
const rows = ref<NotificationRow[]>([])
const total = ref(0)
const counts = ref({ unread: 0 })
const page = ref(1)
const loading = ref(false)
const fKind = ref<string | null>(null)
const fUser = ref<number | null>(null)
const period = ref<(Date | null)[] | null>(null)
const unreadOnly = ref(false)
const recipients = ref<{ user_id: number; name: string }[]>([])

const kindOptions = computed(() => kinds.value.map((k) => ({ value: k.code, label: k.title })))
const kindTitle = (code: string) => kinds.value.find((k) => k.code === code)?.title ?? code

/** сортировка — серверная по колонкам реестра; третий клик снимает */
const sort = useServerSort(load)

function isoDate(d: Date | null | undefined): string | undefined {
  if (!d) return undefined
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function when(iso: string | null, time = false) {
  if (!iso) return '—'
  const d = new Date(iso)
  return time ? d.toLocaleString('ru') : d.toLocaleDateString('ru')
}

async function load() {
  loading.value = true
  try {
    const res = await deliveryApi.notifications({
      event: fKind.value || undefined,
      user_id: fUser.value ?? undefined,
      date_from: isoDate(period.value?.[0]),
      date_to: isoDate(period.value?.[1]),
      unread: unreadOnly.value || undefined,
      page: page.value, page_size: PAGE_SIZE, ...sort.query(),
    })
    rows.value = res.items
    total.value = res.total
    counts.value = res.counts
  } finally {
    loading.value = false
  }
}

function reload() {
  page.value = 1
  load().catch(() => undefined)
}

function onPage(p: number) {
  page.value = p
  load().catch(() => undefined)
}

function setUnread(on: boolean) {
  unreadOnly.value = on
  reload()
}

async function loadRecipients() {
  recipients.value = await deliveryApi.notificationRecipients()
}

onMounted(() => {
  loadKinds().catch(() => undefined)
  loadRecipients().catch(() => undefined)
  load().catch(() => undefined)
})
</script>

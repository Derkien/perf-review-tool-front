<template>
  <!-- Раздел «Виды уведомлений» (change notifications-admin-registry): каталог видов —
       что, когда и кому отправляет система; вид выключается здесь же (право настроек):
       выключенный не приходит никому, «не отправлено» остаётся в «Логе рассылки».
       Реестр отправленных — раздел «Журнал уведомлений»; один раздел — одна таблица
       (заказчик 20.12). Панель — единый вид журналов (02-TABLES §«Журналы») -->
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
    <AppTable attention-exempt="справочник: виды уведомлений — настройки каталога рассылки, у строки нет «закрыто»"
              :value="shownKinds" :loading="kindsLoading" :rows="200" size="small" scrollable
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
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
import { adminApi, deliveryApi } from '../api/endpoints'
import type { NotificationKind } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useAuth } from '../stores/auth'

const auth = useAuth()
const confirmDialog = useAppConfirm()
/** переключатель вида — право настроек системы: вид выключается правкой общей настройки */
const canManage = computed(() => auth.can('ROLE_U_SETTINGS'))

const CHANNEL_TEXT: Record<string, string> = {
  inapp: 'в приложении', log: 'лог сервера', email: 'email', mattermost: 'Mattermost',
}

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

function when(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('ru')
}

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

onMounted(() => { loadKinds().catch(() => undefined) })
</script>

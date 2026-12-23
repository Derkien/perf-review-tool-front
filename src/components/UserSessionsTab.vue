<template>
  <!-- Раздел «Сессии и устройства» (change auth-sessions-admin, приказ 22.12):
       все входы пользователя с устройств («как в телеграмме») и завершение сессий.
       Пользователю раздел не показывается (order:69) — только за правом
       ROLE_R_USER_SESSIONS. Журнал — единый паттерн журналов (02-TABLES §«Журналы»);
       завершение — модалкой причины (Ф6) через общий ReasonDialog. -->
  <section class="journal">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Сессии и устройства</h2>
        <p class="muted small journal-note">
          С каких устройств пользователи входили в систему: устройство, браузер, ОС, IP,
          начало и последняя активность. Завершённая сессия больше не работает: следующий
          запрос с неё отвечает отказом входа, запись остаётся в истории.
        </p>
      </div>
    </div>
    <AppTable attention-exempt="журнал: история входов пользователя по устройствам — записи читают, по ним не работают"
              :value="items" size="small" :loading="loading" table-testid="user-sessions"
             lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE" :total-records="total" :total="total"
             :load-all="loadAllRows"
             :first="(page - 1) * PAGE_SIZE" @page="onPage($event.page + 1)"
             removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
             @sort="sort.onSort">
    <template #filters>
      <Select v-model="status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" show-clear size="small" class="f-field"
              data-testid="filter-status" @update:model-value="reload" />
      <Select v-model="device" :options="DEVICE_OPTIONS" placeholder="Устройство" show-clear
              size="small" class="f-field" data-testid="filter-device"
              @update:model-value="reload" />
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="q" placeholder="Поиск: сотрудник, email, IP, браузер, ОС" size="small"
                   class="w100" data-testid="filter-q" @input="onSearch" />
      </span>
    </template>
    <template #actions>
      <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
              aria-label="Обновить" v-tooltip.top="'Обновить'" @click="load" />
    </template>
    <Column field="user" header="Пользователь" sortable>
      <template #body="{ data: s }">
        <span class="nowrap">
          <router-link v-if="s.employee_id" :to="`/staff/${s.employee_id}`" class="ulink">
            {{ s.user_name }}
          </router-link>
          <span v-else>{{ s.user_name }}</span>
          <span class="muted small"> · {{ s.user_email }}</span>
        </span>
      </template>
    </Column>
    <Column field="device" header="Устройство" sortable>
      <template #body="{ data: s }">
        <Tag :value="DEVICE_LABEL[s.device] || s.device" :severity="s.status === 'active' ? 'success' : 'secondary'"
             v-tooltip.top="{ value: `Браузер: ${s.browser}\nОС: ${s.os}`, class: 'tip-wide' }" />
      </template>
    </Column>
    <Column field="browser" header="Браузер" sortable />
    <Column field="os" header="ОС" sortable />
    <Column field="ip" header="IP" sortable />
    <Column field="started_at" header="Начало" sortable>
      <template #body="{ data: s }">{{ fmt(s.started_at) }}</template>
    </Column>
    <Column field="last_activity_at" header="Последняя активность" sortable>
      <template #body="{ data: s }">{{ fmt(s.last_activity_at) }}</template>
    </Column>
    <Column field="status" header="Статус" sortable>
      <template #body="{ data: s }">
        <Tag v-if="s.status === 'active'" value="действует" severity="success" />
        <Tag v-else value="завершена" severity="danger"
             v-tooltip.top="{ value: revokeNote(s), class: 'tip-wide' }" />
      </template>
    </Column>
    <Column header="Действия" style="width: 110px" frozen align-frozen="right">
      <template #body="{ data: s }">
        <Button v-if="s.status === 'active'" icon="pi pi-power-off" text rounded size="small"
                aria-label="Завершить сессию" v-tooltip.top="'Завершить сессию'"
                :data-testid="`session-revoke-${s.id}`"
                @click="openRevoke('one', s)" />
        <Button icon="pi pi-ban" text rounded size="small" severity="danger"
                aria-label="Завершить все сессии пользователя"
                v-tooltip.top="'Завершить все сессии этого пользователя (кроме вашей текущей)'"
                :data-testid="`session-revoke-all-${s.user_id}`"
                @click="openRevoke('user', s)" />
      </template>
    </Column>
    </AppTable>

    <!-- завершение — с причиной пресетом справочника + комментарий (Ф6); последствия
         в окне словами: сессия перестаёт работать, пользователь входит заново -->
    <ReasonDialog v-model:visible="revokeVisible" header="Завершение сессии"
                  dict-code="session-revoke-reason" confirm-label="Завершить"
                  :busy="revoking" test-id="session-revoke-dialog"
                  @confirm="doRevoke">
      <p v-if="revokeTarget?.mode === 'one'" style="margin:0">
        Сессия <b>{{ revokeTarget?.session.user_name }}</b> с устройства
        «{{ DEVICE_LABEL[revokeTarget?.session.device || ''] || revokeTarget?.session.device }}»
        ({{ revokeTarget?.session.browser }}, {{ revokeTarget?.session.os }}, IP
        {{ revokeTarget?.session.ip }}) будет завершена: пользователь на этом устройстве
        увидит отказ входа и должен будет войти заново.
      </p>
      <p v-else style="margin:0">
        Будут завершены <b>все действующие сессии</b> пользователя
        <b>{{ revokeTarget?.session.user_name }}</b> на всех устройствах — на каждом из них
        потребуется войти заново<template v-if="isSelf">, кроме вашей текущей сессии в этом окне</template>.
      </p>
    </ReasonDialog>
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import ReasonDialog from './ReasonDialog.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { userSessionsApi } from '../api/endpoints'
import type { UserSessionRow } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useServerSort } from '../composables/useServerSort'
import { useAuth } from '../stores/auth'

const STATUS_OPTIONS = [
  { value: 'active', label: 'действует' },
  { value: 'revoked', label: 'завершена' },
]
const DEVICE_OPTIONS = ['компьютер', 'мобильное', 'планшет']
const DEVICE_LABEL: Record<string, string> = {
  'компьютер': 'Компьютер', 'мобильное': 'Мобильное', 'планшет': 'Планшет',
}

const PAGE_SIZE = 50
const status = ref<string | null>(null)
const device = ref<string | null>(null)
const q = ref('')
const items = ref<UserSessionRow[]>([])
const total = ref(0)
const page = ref(1)
const loading = ref(false)

const sort = useServerSort(load)

function reload() {
  page.value = 1
  load()
}

function onPage(p: number) {
  page.value = p
  load()
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
function onSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(reload, 300)
}

function listPage(listPageNo: number) {
  return userSessionsApi.list({ status: status.value || undefined,
                                device: device.value || undefined,
                                q: q.value.trim() || undefined,
                                page: listPageNo, page_size: PAGE_SIZE,
                                ...sort.query() })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    items.value = res.items
    total.value = res.total
  } finally {
    loading.value = false
  }
}

/** «Скачать таблицу»: все сессии под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

onMounted(load)

function fmt(value: string): string {
  return value ? new Date(value).toLocaleString('ru') : ''
}

function revokeNote(s: UserSessionRow): string {
  return [s.revoked_by && `Завершил: ${s.revoked_by}`,
          s.revoked_at && `Когда: ${fmt(s.revoked_at)}`,
          s.revoke_reason && `Причина: ${s.revoke_reason}`,
          s.revoke_comment].filter(Boolean).join('\n')
}

// --- завершение сессий: одна или все сессии пользователя, с причиной (Ф6) ---
type RevokeMode = 'one' | 'user'
const auth = useAuth()
const revokeVisible = ref(false)
const revoking = ref(false)
const revokeTarget = ref<{ mode: RevokeMode; session: UserSessionRow } | null>(null)
/** цель — сам вызывающий: массовое действие свою текущую сессию не гасит (сервер) */
const isSelf = computed(() =>
  revokeTarget.value != null && revokeTarget.value.session.user_id === auth.me?.id)

function openRevoke(mode: RevokeMode, session: UserSessionRow) {
  revokeTarget.value = { mode, session }
  revokeVisible.value = true
}

async function doRevoke({ reason, comment }: { reason: string; comment: string }) {
  if (!revokeTarget.value) return
  revoking.value = true
  try {
    const { session, mode } = revokeTarget.value
    if (mode === 'one') await userSessionsApi.revoke(session.id, { reason, comment })
    else await userSessionsApi.revokeUser(session.user_id, { reason, comment })
    revokeVisible.value = false
    await load()
  } finally {
    revoking.value = false
  }
}
</script>

<style scoped>
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.nowrap { white-space: nowrap; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

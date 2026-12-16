<template>
  <div class="page">
    <div class="head">
      <h1 style="margin:0">Уведомления</h1>
      <div class="head-actions">
        <span v-if="total" class="muted">
          {{ shown }} из {{ total }}{{ unreadCount ? ` · непрочитанных: ${unreadCount}` : '' }}
        </span>
        <Button v-if="items.some((i) => !i.is_read)" icon="pi pi-check-double" label="Прочитать все" text size="small"
                @click="readAll" />
      </div>
    </div>

    <div v-if="items.length" class="list">
      <div v-for="n in items" :key="n.id" class="item" :class="{ unread: !n.is_read }"
           @click="read(n)">
        <i :class="icons[n.event] || 'pi pi-bell'" class="item-icon" />
        <div class="item-body">
          <div class="item-title" :class="{ bold: !n.is_read }">{{ n.title }}</div>
          <div v-if="n.body" class="item-text">{{ n.body }}</div>
        </div>
        <div class="item-meta">
          <span v-if="!n.is_read" class="dot" title="непрочитано" />
          <span class="muted small">{{ shortDate(n.created_at) }}</span>
        </div>
      </div>
    </div>
    <p v-else class="muted">Уведомлений нет.</p>
    <div v-if="shown < total" class="more-row">
      <Button :label="`Показать ещё (${total - shown})`" size="small" text
              :loading="loading" @click="loadMore" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import { notificationsApi } from '../api/endpoints'

const router = useRouter()

const items = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
const PAGE = 30
const shown = computed(() => items.value.length)
const icons: Record<string, string> = {
  'stage-started': 'pi pi-flag', 'peer-assignment': 'pi pi-star',
  'deadline-reminder': 'pi pi-clock', 'calibration-started': 'pi pi-sliders-h',
  'host-assigned': 'pi pi-crown', 'nomination-decision': 'pi pi-arrow-circle-up',
  'leader-assessment-started': 'pi pi-pencil', 'cycle-broadcast': 'pi pi-megaphone', 'cycle-cancelled': 'pi pi-ban',
  'cycle-closed': 'pi pi-check-circle', 'self-edit-request': 'pi pi-file-edit',
  'self-edit-decision': 'pi pi-file-check',
}
const unreadCount = computed(() => items.value.filter((i) => !i.is_read).length)

function shortDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
  return sameDay ? time : `${d.toLocaleDateString('ru')} ${time}`
}

onMounted(load)

async function load() {
  const page = await notificationsApi.mine(1, PAGE)
  items.value = page.items
  total.value = page.total
}

async function loadMore() {
  loading.value = true
  try {
    const page = await notificationsApi.mine(Math.floor(items.value.length / PAGE) + 1, PAGE)
    items.value = [...items.value, ...page.items]
    total.value = page.total
  } finally { loading.value = false }
}

async function read(n: any) {
  if (!n.is_read) {
    await notificationsApi.markRead(n.id)
    n.is_read = true
  }
  // диплинк: клик по уведомлению с url ведёт по адресу (9.1);
  // старые записи хранят "/#/path" — роутеру нужен путь без hash-префикса
  if (n.url) router.push(n.url.replace(/^\/#/, ''))
}
async function readAll() {
  await notificationsApi.readAll()
  items.value = items.value.map((i) => ({ ...i, is_read: true }))
}

</script>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.head-actions { display: flex; align-items: center; gap: 12px; }
.list { max-width: 720px; display: flex; flex-direction: column; gap: 6px; }
.item {
  display: flex; gap: 12px; align-items: center; padding: 9px 12px;
  border: 1px solid #e2e8f0; border-radius: 8px; cursor: pointer;
  background: #fff;
}
.item:hover { background: #f8fafc; }
.item.unread { background: #eff6ff; border-color: #bfdbfe; }
.item-icon { font-size: 1.05rem; color: #2563eb; flex-shrink: 0; }
.item:not(.unread) .item-icon { color: #94a3b8; }
.item-body { flex: 1; min-width: 0; }
.item-title { font-size: 0.9rem; color: #334155; overflow-wrap: anywhere; }
.item-title.bold { font-weight: 600; color: #0f172a; }
.item:not(.unread) .item-title { color: #64748b; }
.item-text { font-size: 0.8rem; color: #64748b; margin-top: 2px; overflow-wrap: anywhere; }
.item-meta { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #2563eb; display: inline-block; }
.small { font-size: 0.78rem; }
.more-row { margin-top: 10px; display: flex; justify-content: center; }
</style>

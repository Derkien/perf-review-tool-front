<template>
  <div class="layout">
    <aside class="sidebar" :class="{ 'in-admin': inAdmin }">
      <div class="brand">PR Tool</div>
      <!-- админка: вместо общего меню — её разделы группами (референс — боковое меню
           настроек Jira / Ant Design Pro: группы раскрываются, текущий пункт подсвечен) -->
      <nav v-if="inAdmin" ref="adminNav" class="menu admin-menu" data-testid="admin-menu" aria-label="Разделы админки">
        <button type="button" class="menu-back" data-testid="admin-back" @click="leaveAdmin">
          <i class="pi pi-arrow-left" /> Назад
        </button>
        <div class="menu-caption">Админ</div>
        <PanelMenu :model="adminMenu" v-model:expanded-keys="adminExpanded" class="admin-nav" />
      </nav>
      <ul v-else class="menu">
        <li v-for="item in items" :key="item.to">
          <router-link :to="item.to" :class="{ active: $route.path === (item.path || item.to) }">
            <i :class="item.icon" /> {{ item.label }}
            <Badge v-if="item.counter && item.counter() > 0" :value="item.counter()"
                   severity="warn" class="menu-badge" />
          </router-link>
        </li>
      </ul>
      <div class="sidebar-footer muted">{{ auth.me?.email }} · {{ roleLabel }}</div>
    </aside>
    <main class="content">
      <header class="topbar">
        <div></div>
        <div class="flex gap-8 align-center">
          <Badge v-if="unread > 0" :value="unread" severity="warn">
            <i class="pi pi-bell" style="cursor: pointer" @click="$router.push('/notifications')" />
          </Badge>
          <i v-else class="pi pi-bell muted" style="cursor: pointer" @click="$router.push('/notifications')" />
          <Badge v-if="errCount > 0" :value="errCount" severity="danger">
            <i class="pi pi-exclamation-triangle" style="cursor: pointer" @click="errorLogVisible = true" />
          </Badge>
          <i v-else class="pi pi-exclamation-triangle muted" style="cursor: pointer"
             v-tooltip.bottom="'Журнал ошибок'" @click="errorLogVisible = true" />
          <div class="avatar" v-tooltip.bottom="'Мой профиль'" @click="goProfile">
            {{ initials }}
          </div>
          <Button label="Выйти" text size="small" @click="logout" />
        </div>
      </header>
      <router-view />
    </main>
    <!-- глобальная модалка подтверждений действий (fixes9) -->
    <AppConfirmDialog />
    <!-- окно переходов сущности: ссылка «Переходы» в карточках открывает его, не страницу -->
    <EntityTransitionsDialog />

    <Dialog v-model:visible="errorLogVisible" modal header="Журнал ошибок (сессия)" style="width: 780px">
      <p class="muted" style="font-size:.85rem">
        Последние {{ errorLog.length }} ошибок с контекстом. Скопируйте и отправьте в поддержку —
        без консоли разработчика.
      </p>
      <div style="display:flex; justify-content:flex-end; margin-bottom:8px">
        <Button label="Копировать всё" size="small" severity="secondary" @click="copyErrors" />
      </div>
      <div v-for="(e, i) in errorLog" :key="i" class="err-row">
        <div class="err-head">
          <b :class="'ek-' + e.kind">{{ e.kind }}</b>
          <span class="muted">{{ new Date(e.at).toLocaleString('ru') }}</span>
          <span v-if="e.status" class="muted">HTTP {{ e.status }}</span>
        </div>
        <div class="err-msg">{{ e.message }}</div>
        <div class="muted err-ctx">{{ e.user_id }} · {{ e.route }} · {{ e.url }}</div>
      </div>
      <p v-if="!errorLog.length" class="muted">ошибок нет 🎉</p>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Badge from 'primevue/badge'
import PanelMenu from 'primevue/panelmenu'
import { useAuth } from '../stores/auth'
import { ADMIN_ENTRY_PERMS, useAdminMenu } from './adminMenu'
import { getErrorLog } from '../api/errors'
import { notificationsApi } from '../api/endpoints'
import AppConfirmDialog from '../components/AppConfirmDialog.vue'
import EntityTransitionsDialog from '../components/EntityTransitionsDialog.vue'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const unread = ref(0)
const assignmentsOpen = ref(0)
/** версии с проблемным реестром — значок пункта «Админ»; считается только тем,
 *  кто вправе управлять матрицами (у остальных поля в ответе нет) */
const registryAttention = ref(0)
let pollTimer: number | undefined
const errCount = ref(0)
const errorLogVisible = ref(false)
const errorLog = ref<any[]>([])

function refreshErrors() {
  errorLog.value = [...getErrorLog()]
  errCount.value = errorLog.value.length
}

function copyErrors() {
  const text = JSON.stringify(errorLog.value, null, 1)
  navigator.clipboard.writeText(text)
}

const roleLabel = computed(
  () => ({ admin: 'админ', cto: 'СТО', 'line-manager': 'лин. рукль', 'functional-manager': 'функц. рукль', employee: 'сотрудник' }[auth.role] || auth.role),
)

// меню динамически зависит от пермишенов (fixes5): пункты без perm — всем аутентифицированным;
// perm может быть массивом — пункт виден с любым из списка (гейт /admin синхронен роутеру)
const allItems: { to: string; label: string; icon: string; perm?: string | string[]
  counter?: () => number }[] = [
  { to: '/dashboard', label: 'Дашборд цикла', icon: 'pi pi-chart-bar', perm: 'ROLE_R_DASHBOARD' },
  { to: '/staff', label: 'Сотрудники', icon: 'pi pi-users', perm: 'ROLE_R_STAFF' },
  { to: '/my-review', label: 'Моё ревью', icon: 'pi pi-pencil' },
  { to: '/assessments', label: 'Оценки', icon: 'pi pi-star',
    counter: () => assignmentsOpen.value },
  { to: '/calibration', label: 'Калибровки', icon: 'pi pi-sliders-h', perm: 'ROLE_V_REVIEW_RESULT' },
  { to: '/decisions', label: 'Решения и бюджет', icon: 'pi pi-wallet', perm: 'ROLE_R_DECISION_ANY' },
  { to: '/nominations', label: 'Номинации', icon: 'pi pi-arrow-circle-up', perm: 'ROLE_R_NOMINATION' },
  { to: '/imports', label: 'Импорт', icon: 'pi pi-download', perm: 'ROLE_C_IMPORT' },
  { to: '/admin', label: 'Админ', icon: 'pi pi-cog', perm: ADMIN_ENTRY_PERMS,
    // значок нерешённых вопросов реестра (change competency-assessor-reconfirmation,
    // design реш. 5): число живых версий, где некому оценивать; с ним вход в админку
    // ведёт прямо к проблемным матрицам
    counter: () => registryAttention.value },
]
const items = computed(() => allItems.filter((i) =>
  !i.perm || (Array.isArray(i.perm) ? i.perm.some((p) => auth.can(p)) : auth.can(i.perm)))
  .map((i) => (i.to === '/admin' && registryAttention.value > 0
    ? { ...i, path: '/admin', to: '/admin/schemas?attention=1' }
    : { ...i, path: i.to })))

// --- меню админки в боковой колонке: группы раскрыты все сразу, свёрнутые раскрывает
//     клик в заголовок; вход в раздел разворачивает его группу ---
const { groups: adminGroups, section: adminSection } = useAdminMenu()
const canAdmin = computed(() => items.value.some((i) => i.to === '/admin'))
const inAdmin = computed(() => canAdmin.value && route.path.startsWith('/admin'))
const adminMenu = computed(() => adminGroups.value.map((g) => ({
  key: g.key, label: g.title, icon: g.icon,
  items: g.sections.map((sec) => ({
    key: sec.key, label: sec.label,
    // «текущий» — совпадение раздела URL с ключом (страницы типа «Стейт-машин» — тот же раздел)
    class: { 'is-current': sec.key === adminSection.value },
    command: () => void router.push(sec.key === 'schemas' && registryAttention.value > 0
      ? '/admin/schemas?attention=1' : `/admin/${sec.key}`),
  })),
})))
const adminExpanded = ref<Record<string, boolean>>({})
watch(adminGroups, (gs) => {
  adminExpanded.value = Object.fromEntries(gs.map((g) => [g.key, true]))
}, { immediate: true })
watch(adminSection, async (sec) => {
  const g = adminGroups.value.find((x) => x.sections.some((s) => s.key === sec))
  if (g) adminExpanded.value[g.key] = true
  // на низком экране пункт ниже видимой части колонки — доводится до глаз; два кадра:
  // классы раскрытия групп снимаются кадром позже высоты (анимация в колонке выключена)
  await nextTick()
  await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  adminNav.value?.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })
const adminNav = ref<HTMLElement | null>(null)
// «Назад» — последний маршрут вне админки (после рефреша — дашборд)
let lastMainPath = '/dashboard'
watch(() => route.path, (p) => { if (!p.startsWith('/admin')) lastMainPath = p })
function leaveAdmin() {
  void router.push(lastMainPath)
}

async function refreshUnread() {
  if (!auth.isAuthed) return
  try {
    // один агрегирующий запрос на тик: непрочитанные + открытые задания (реш. 8)
    const counters = await notificationsApi.unreadCount()
    unread.value = counters.count
    assignmentsOpen.value = counters.open_assignments || 0
    registryAttention.value = auth.can('ROLE_U_COMPETENCY_MATRIX')
      ? counters.registry_attention || 0 : 0
  } catch { /* тихо */ }
}
watch(() => route.path, refreshUnread)
// масс-действия (рассылка/задания) шлют событие — счётчик обновляется сразу,
// не ждём поллинга 60 с (долг №9)
onMounted(() => window.addEventListener('prtool:refresh-unread', refreshUnread))
watch(() => errorLogVisible.value, refreshErrors)
onMounted(() => window.addEventListener('prtool:error-logged', refreshErrors))
onMounted(refreshUnread)
// поллинг счётчиков раз в 60 с: пауза при скрытой вкладке, очистка на unmount (8.6)
onMounted(() => {
  pollTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshUnread()
  }, 60_000)
  document.addEventListener('visibilitychange', refreshUnread)
})
onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', refreshUnread)
})

function logout() {
  auth.logout()
  router.push('/login')
}

const initials = computed(() => {
  const name = auth.me?.full_name || auth.me?.email || '?'
  return name.split(/[\s._@]+/).filter(Boolean).slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase()).join('')
})

async function goProfile() {
  const me = auth.me as any
  if (me?.employee_id) {
    router.push(`/staff/${me.employee_id}`)
    return
  }
  // без профиля сотрудника — обновляем me (employee_id мог появиться после импорта кадровой)
  try {
    await auth.fetchMe()
    const fresh = auth.me as any
    if (fresh?.employee_id) router.push(`/staff/${fresh.employee_id}`)
    else router.push('/notifications')
  } catch { /* тихо */ }
}
</script>

<style scoped>
.layout { display: flex; min-height: 100vh; }
.sidebar {
  width: 230px; background: #1e293b; color: #e2e8f0; display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh;
}
.brand { font-weight: 700; font-size: 1.1rem; padding: 18px 16px; color: #fff; }
.menu { list-style: none; padding: 0; margin: 8px 0; flex: 1; }
.menu a, .menu-back {
  display: flex; align-items: center; gap: 10px; padding: 10px 16px; color: #cbd5e1;
  text-decoration: none; font-size: 0.92rem;
}
.menu a.active, .menu a:hover, .menu-back:hover { background: #334155; color: #fff; }
.menu-back { background: none; border: 0; cursor: pointer; font-family: inherit; width: 100%; text-align: left; }
.admin-menu { margin: 0; padding-bottom: 10px; overflow-y: auto; }
.menu-caption { padding: 4px 16px 6px; font-size: .72rem; font-weight: 600; letter-spacing: .06em;
  text-transform: uppercase; color: #94a3b8; }
/* PanelMenu в тёмной колонке: цвета темы — переменные компонента, заданные на его корне */
.admin-nav {
  --p-panelmenu-gap: 0;
  --p-panelmenu-panel-background: transparent;
  --p-panelmenu-panel-border-color: transparent;
  --p-panelmenu-panel-padding: 0;
  --p-panelmenu-panel-color: #cbd5e1;
  --p-panelmenu-item-color: #cbd5e1;
  --p-panelmenu-item-focus-background: #334155;
  --p-panelmenu-item-focus-color: #fff;
  --p-panelmenu-item-icon-color: #94a3b8;
  --p-panelmenu-item-icon-focus-color: #fff;
  --p-panelmenu-submenu-icon-color: #94a3b8;
  --p-panelmenu-submenu-icon-focus-color: #fff;
  --p-panelmenu-item-padding: 9px 14px;
  --p-panelmenu-item-gap: 8px;
  --p-panelmenu-submenu-indent: 34px;
  font-size: 0.92rem;
}
.admin-nav :deep(.p-panelmenu-header-content),
.admin-nav :deep(.p-panelmenu-item-content) { border-radius: 0; }
.admin-nav :deep(.p-panelmenu-header-label) { color: #fff; font-weight: 600; }
/* группы раскрываются без анимации: высота колонки сразу окончательная — текущий пункт
   доводится до глаз при входе, а не в середине анимации */
.admin-nav :deep(.p-collapsible-enter-active),
.admin-nav :deep(.p-collapsible-leave-active) { animation: none; }
.admin-nav :deep(.p-panelmenu-item.is-current > .p-panelmenu-item-content) {
  background: #334155; color: #fff; box-shadow: inset 3px 0 0 #818cf8;
}
.sidebar-footer { padding: 14px 16px; }
.avatar {
  width: 34px; height: 34px; border-radius: 50%; background: #3b82f6; color: #fff;
  display: flex; align-items: center; justify-content: center; font-size: 0.8rem;
  font-weight: 700; cursor: pointer; user-select: none; flex-shrink: 0;
}
.avatar:hover { background: #2563eb; }
.err-row { border: 1px solid #f1f5f9; border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; }
.err-head { display: flex; gap: 10px; align-items: center; font-size: .78rem; }
.ek-api { color: #b91c1c; } .ek-render { color: #b45309; } .ek-unhandled { color: #6d28d9; }
.err-msg { font-family: monospace; font-size: .8rem; margin: 4px 0; word-break: break-all; }
.err-ctx { font-size: .72rem; }
.content { flex: 1; min-width: 0; }
.topbar {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 20px; background: #fff; border-bottom: 1px solid #e2e8f0;
}
.flex { display: flex; } .gap-8 { gap: 12px; } .align-center { align-items: center; }
@media (max-width: 800px) {
  .sidebar { width: 60px; }
  .sidebar .brand { font-size: 0.8rem; padding: 14px 8px; }
  .menu a span, .menu a { font-size: 0; }
  .menu a i { font-size: 1rem; }
  .sidebar-footer { display: none; }
  /* меню админки — только текстом: узкая колонка его не вмещает */
  .sidebar.in-admin { width: 230px; }
}
</style>

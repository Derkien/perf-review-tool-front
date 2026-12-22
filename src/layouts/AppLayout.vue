<template>
  <div class="layout" :class="{ 'menu-open': menuOpen }">
    <!-- затемнение под выдвижным меню на узком экране: клик по нему закрывает панель -->
    <div v-if="menuOpen" class="menu-overlay" data-testid="menu-overlay" @click="closeMenu" />
    <aside class="sidebar" :class="{ open: menuOpen }">
      <div class="brand">PR Tool</div>
      <!-- единое меню системы (change ui-rules-guard): группы по смыслу, видимость по
           правам; группы сворачиваются, активная раскрыта, пункт подсвечен. Две зоны
           (Н7): функционал, ниже подпись-зона «Администрирование» и админ-группы -->
      <nav ref="navEl" class="menu-scroll">
        <PanelMenu :model="menu" v-model:expanded-keys="expanded" class="main-nav"
                   data-testid="main-menu" aria-label="Разделы системы">
          <!-- счётчик пункта — значок в своём слоте иконки (PrimeVue Badge значение
               в слоте не печатает иначе); значок нерешённых вопросов реестра ведёт
               прямо к проблемным матрицам -->
          <template #itemicon="{ item }">
            <Badge v-if="item.badge && item.badge() > 0" :value="item.badge()"
                   severity="warn" class="menu-badge" />
          </template>
        </PanelMenu>
      </nav>
      <div class="sidebar-footer muted">{{ auth.me?.email }} · {{ roleLabel }}</div>
    </aside>
    <main class="content">
      <header class="topbar">
        <div class="topbar-side">
          <!-- узкий экран: колонка скрыта, «Меню» выдвигает панель (openspec: adaptive-layout) -->
          <button v-if="isNarrow" type="button" class="topbar-btn" data-testid="menu-toggle"
                  aria-label="Меню" v-tooltip.bottom="'Меню'" @click="menuOpen = !menuOpen">
            <i class="pi pi-bars" />
          </button>
        </div>
        <div class="flex gap-8 align-center">
          <!-- счётчики — свой значок в углу кнопки: PrimeVue Badge с иконкой в слоте
               значение не печатает (<slot>{{ value }}</slot>) — получалась пилюля вокруг
               иконки без числа (поймано e2e 19.12) -->
          <button type="button" class="topbar-btn" :class="{ muted: !unread }" data-testid="bell-button"
                  aria-label="Уведомления" v-tooltip.bottom="'Уведомления'"
                  @click="$router.push('/notifications')">
            <i class="pi pi-bell" />
            <span v-if="unread > 0" class="topbar-count warn" data-testid="unread-count">{{ unread }}</span>
          </button>
          <!-- журнал ошибок — раздел (openspec: error-journal): окно в этом шаблоне
               рендерилось нативным <dialog> без open (компонент не был импортирован) -->
          <button type="button" class="topbar-btn" :class="{ muted: !errCount }"
                  data-testid="error-log-button" aria-label="Журнал ошибок"
                  v-tooltip.bottom="'Журнал ошибок'" @click="$router.push('/errors')">
            <i class="pi pi-exclamation-triangle" />
            <span v-if="errCount > 0" class="topbar-count danger" data-testid="error-count">{{ errCount }}</span>
          </button>
          <ThemeToggle />
          <button type="button" class="topbar-btn avatar-btn" aria-label="Мой профиль"
                  v-tooltip.bottom="'Мой профиль'" @click="goProfile">
            {{ initials }}
          </button>
          <!-- «Мои права» (change access-role-cards): страница профиля — сводка своих
               прав; вход из шапки рядом с «Выйти» (Н11), пункта в меню нет. На телефоне
               иконкой: подпись не переносится в шапке -->
          <Button v-if="!isNarrow" label="Мои права" text size="small"
                  data-testid="my-rights-button" @click="$router.push('/my-rights')" />
          <button v-else type="button" class="topbar-btn muted" aria-label="Мои права"
                  v-tooltip.bottom="'Мои права'" data-testid="my-rights-button"
                  @click="$router.push('/my-rights')">
            <i class="pi pi-id-card" />
          </button>
          <!-- на телефоне «Выйти» — иконкой: подпись не переносится в шапке -->
          <Button v-if="!isNarrow" label="Выйти" text size="small" @click="logout" />
          <button v-else type="button" class="topbar-btn muted" aria-label="Выйти"
                  v-tooltip.bottom="'Выйти'" @click="logout">
            <i class="pi pi-sign-out" />
          </button>
        </div>
      </header>
      <!-- тропа страницы — одна на приложение, над содержимым (openspec ui-rules-guard);
           своей стартовой странице крошек нет -->
      <AppBreadcrumbs :items="crumbs" class="layout-crumbs" />
      <router-view />
    </main>
    <!-- «наверх» (заказчик 20.12): длинная таблица прокручена — круглая кнопка справа внизу
         возвращает к началу страницы; появляется после 400 px прокрутки. aria-label и
         testid — через button-props: атрибуты самого ScrollTop никуда не пробрасываются -->
    <ScrollTop :button-props="{ 'aria-label': 'Наверх', title: 'Наверх', 'data-testid': 'scroll-top' }" />
    <!-- глобальная модалка подтверждений действий (fixes9) -->
    <AppConfirmDialog />
    <!-- окно переходов сущности: ссылка «Переходы» в карточках открывает его, не страницу -->
    <EntityTransitionsDialog />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Badge from 'primevue/badge'
import PanelMenu from 'primevue/panelmenu'
import ScrollTop from 'primevue/scrolltop'
import { useAuth } from '../stores/auth'
import { SECTION_LABELS, adminSectionOf } from './adminMenu'
import type { MainMenuItem } from './mainMenu'
import { menuCounters, visibleColumn } from './mainMenu'
import { homeForAuth, trailFor } from './breadcrumbs'
import { titleForPath } from './routeTitles'
import { labelFor } from '../composables/usePageLabel'
import { getErrorLog } from '../api/errors'
import { notificationsApi } from '../api/endpoints'
import AppBreadcrumbs from '../components/AppBreadcrumbs.vue'
import AppConfirmDialog from '../components/AppConfirmDialog.vue'
import EntityTransitionsDialog from '../components/EntityTransitionsDialog.vue'
import ThemeToggle from '../components/ThemeToggle.vue'
import { useNarrowScreen } from '../composables/useNarrowScreen'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const unread = ref(0)
let pollTimer: number | undefined

// --- узкий экран (openspec: adaptive-layout): колонка меню становится выдвижной
//     панелью за кнопкой «Меню»; шире — колонка, как было ---
const isNarrow = useNarrowScreen()
const menuOpen = ref(false)
function closeMenu() {
  menuOpen.value = false
}
// экран стал широким — панель больше не нужна
watch(isNarrow, (narrow) => { if (!narrow) closeMenu() })
// смена маршрута закрывает панель (выбор пункта меню)
watch(() => route.path, closeMenu)
// тело страницы под открытой панелью не прокручивается
watch(menuOpen, (open) => { document.body.style.overflow = open ? 'hidden' : '' })
const onKeydown = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu() }
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
/** записи журнала ошибок сессии — счётчик у кнопки шапки (раздел /errors) */
const errCount = ref(getErrorLog().length)

function refreshErrors() {
  errCount.value = getErrorLog().length
}

const roleLabel = computed(
  () => ({ admin: 'админ', cto: 'СТО', 'line-manager': 'лин. рукль', 'functional-manager': 'функц. рукль', employee: 'сотрудник' }[auth.role] || auth.role),
)

// --- единое меню по правам (change ui-rules-guard): пункты и их права — mainMenu.ts
//     (один источник с domain/rights); группы без доступных пунктов скрыты; колонка
//     — две зоны (Н7): функционал, подпись-зона «Администрирование», админ-группы ---
const groups = computed(() => visibleColumn((p) => auth.can(p), !!auth.me?.has_subordinates))

/** активный пункт: раздел админки — по разделу URL (params или путь), обычный — по базе
 *  адреса (страница сущности подсвечивает свой раздел: /staff/17 → «Сотрудники») */
function isActive(item: MainMenuItem) {
  if (item.section) {
    // страница истории сессии (/sessions/<id>) — часть раздела «Ассесмент-сессии»
    const path = route.path.replace(/^\/sessions\/\d+(\/|$)/, '/admin/assessment-sessions/')
    const section = String(route.params?.section || '') || adminSectionOf(path)
    return item.section === section
  }
  return route.path === item.to || route.path.startsWith(`${item.to}/`)
}

/** цель пункта: значок нерешённых вопросов реестра — вход сразу к проблемным матрицам */
function targetOf(item: MainMenuItem) {
  return item.to === '/admin/schemas' && menuCounters.registryAttention > 0
    ? '/admin/schemas?attention=1' : item.to
}

const menu = computed(() => groups.value.map((entry) => {
  // подпись-зона «Администрирование» (Н7): disabled — не кнопка (PanelMenu не
  // раскрывает и не подсвечивает её), адреса и команды нет; стилизует .menu-zone ниже
  if ('zone' in entry) {
    return { key: entry.key, label: entry.title, disabled: true, class: 'menu-zone' }
  }
  return {
    key: entry.key, label: entry.title, icon: entry.icon,
    items: entry.items.map((item) => ({
      key: `${entry.key}:${item.to}`,
      label: item.label,
      // href пункта — его адрес (hash-якорь: крошки и меню — одно дерево, Н6/G14;
      // нативный переход и открытие в новой вкладке дают тот же диплинк); переход делает
      // command — PanelMenu не пускает браузерную навигацию при команде
      url: `#${item.to}`,
      class: { 'is-current': isActive(item) },
      badge: item.counter ? () => menuCounters[item.counter!] : undefined,
      command: ({ originalEvent }: { originalEvent?: Event }) => {
        // href — семантика/G14; переход один — через роутер
        originalEvent?.preventDefault()
        closeMenu()
        void router.push(targetOf(item))
      },
    })),
  }
}))

// активная группа раскрыта, пункт доведён до глаз (крошки и меню — одно дерево,
// заказчик: «клики по хлебу должны вести в какой-то раздел слева»); остальные
// группы раскрывает сам пользователь. Подпись-зона (Н7) — не группа: элементов
// и подсветки у неё нет, в расчёт активной группы она не попадает
const expanded = ref<Record<string, boolean>>({})
const activeGroupKey = computed(() =>
  groups.value.find((e) => !('zone' in e) && e.items.some(isActive))?.key ?? null)
watch(activeGroupKey, (key) => { if (key) expanded.value[key] = true }, { immediate: true })
const navEl = ref<HTMLElement | null>(null)
watch(() => route.path, async () => {
  // пункт ниже видимой части колонки — доводится до глаз; два кадра: классы раскрытия
  // групп снимаются кадром позже высоты (анимация в колонке выключена)
  await nextTick()
  await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  navEl.value?.querySelector('.p-panelmenu-item.is-current')
    ?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })

// тропа страницы — из адреса (иерархия разделов, не история); подпись сущности
// (ФИО карточки, «Черновик #N») ставит сама страница и только для своего адреса
// (labelFor); своей стартовой странице (дашборд или «Оценки») крошек не нужно
const home = computed(() => homeForAuth((p: string) => auth.can(p)))
const crumbs = computed(() =>
  route.path === home.value ? [] : trailFor(route.path, home.value, labelFor(route.path)))
// заголовок вкладки браузера называет раздел — дешёвая ориентация во вкладках;
// админка — названием своего раздела
watch(() => route.path, (p) => {
  const title = p.startsWith('/admin')
    ? SECTION_LABELS[adminSectionOf(p) ?? ''] ?? 'Админ'
    : titleForPath(p)
  document.title = title ? `${title} — Perf Review Tool` : 'Perf Review Tool'
}, { immediate: true })

async function refreshUnread() {
  if (!auth.isAuthed) return
  try {
    // один агрегирующий запрос на тик: непрочитанные + открытые задания (реш. 8)
    const counters = await notificationsApi.unreadCount()
    unread.value = counters.count
    menuCounters.assignmentsOpen = counters.open_assignments || 0
    // значок нерешённых вопросов реестра считается только тем, кто вправе управлять
    // матрицами (у остальных поля в ответе нет)
    menuCounters.registryAttention = auth.can('ROLE_U_COMPETENCY_MATRIX')
      ? counters.registry_attention || 0 : 0
  } catch { /* тихо */ }
}
watch(() => route.path, refreshUnread)
// масс-действия (рассылка/задания) шлют событие — счётчик обновляется сразу,
// не ждём поллинга 60 с (долг №9)
onMounted(() => window.addEventListener('prtool:refresh-unread', refreshUnread))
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
  width: 230px; background: var(--t-ink-2); color: var(--t-on-ink); display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh;
}
.brand { font-weight: 700; font-size: 1.1rem; padding: 18px 16px; color: var(--t-on-color); }
/* колонка меню прокручивается независимо от подписи пользователя внизу */
.menu-scroll { flex: 1; overflow-y: auto; margin: 8px 0 0; padding-bottom: 10px; }
/* PanelMenu в тёмной колонке: цвета темы — переменные компонента, заданные на его корне */
.main-nav {
  --p-panelmenu-gap: 0;
  --p-panelmenu-panel-background: transparent;
  --p-panelmenu-panel-border-color: transparent;
  --p-panelmenu-panel-padding: 0;
  --p-panelmenu-panel-color: var(--t-on-ink-soft);
  --p-panelmenu-item-color: var(--t-on-ink-soft);
  --p-panelmenu-item-focus-background: var(--t-ink-3);
  --p-panelmenu-item-focus-color: var(--t-on-color);
  --p-panelmenu-item-icon-color: var(--t-text-faint);
  --p-panelmenu-item-icon-focus-color: var(--t-on-color);
  --p-panelmenu-submenu-icon-color: var(--t-text-faint);
  --p-panelmenu-submenu-icon-focus-color: var(--t-on-color);
  --p-panelmenu-item-padding: 9px 14px;
  --p-panelmenu-item-gap: 8px;
  --p-panelmenu-submenu-indent: 34px;
  font-size: 0.92rem;
}
.main-nav :deep(.p-panelmenu-header-content),
.main-nav :deep(.p-panelmenu-item-content) { border-radius: 0; }
.main-nav :deep(.p-panelmenu-header-label) { color: var(--t-on-color); font-weight: 600; }
/* подпись-зона «Администрирование» (Н7): строка-заголовок над админ-группами — не
   кнопка (disabled, без hover-подсветки), как заголовки секций сайдбара GitLab /
   Ant Design Pro (референс К8) */
.main-nav :deep(.menu-zone .p-panelmenu-header) { background: none; }
.main-nav :deep(.menu-zone .p-panelmenu-header-content) { background: none; cursor: default; }
.main-nav :deep(.menu-zone .p-panelmenu-header-link) { pointer-events: none; }
.main-nav :deep(.menu-zone .p-panelmenu-header-label) {
  color: var(--t-text-faint); font-size: 0.72rem; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.05em;
}
/* К2/G09: подпись не ближе 12 px к краям колонки */
.main-nav :deep(.menu-zone .p-panelmenu-header-link) { padding: 12px 14px 4px; }
/* группы раскрываются без анимации: высота колонки сразу окончательная — текущий пункт
   доводится до глаз при входе, а не в середине анимации */
.main-nav :deep(.p-collapsible-enter-active),
.main-nav :deep(.p-collapsible-leave-active) { animation: none; }
.main-nav :deep(.p-panelmenu-item.is-current > .p-panelmenu-item-content) {
  background: var(--t-ink-3); color: var(--t-on-color); box-shadow: inset 3px 0 0 var(--t-violet-light);
}
.sidebar-footer { padding: 14px 16px; }
.content { flex: 1; min-width: 0; }
/* тропа выравнивается с содержимым страницы (.page) */
.layout-crumbs { margin: 0; padding: 12px 20px 0; }
.topbar {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 20px; background: var(--t-surface); border-bottom: 1px solid var(--t-border);
}
.flex { display: flex; } .gap-8 { gap: 12px; } .align-center { align-items: center; }
/* иконки шапки — настоящие кнопки с единой целью 40×40 (доступность и тач) */
.topbar-btn {
  position: relative;
  min-width: 40px; min-height: 40px; width: 40px; height: 40px; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
  background: none; border: 0; border-radius: 50%; cursor: pointer;
  color: var(--t-text-3); font-family: inherit; font-size: 1.05rem; user-select: none;
}
.topbar-btn:hover { background: var(--t-surface-alt); }
.topbar-btn.muted { color: var(--t-text-faint); }
.topbar-btn.muted:hover { color: var(--t-text-muted); background: none; }
/* счётчик в углу кнопки шапки: непрочитанные — янтарный, ошибки — красный (цвета
  _badge темы), число — до трёх знаков */
.topbar-count {
  position: absolute; top: 1px; right: 0; min-width: 17px; height: 17px; padding: 0 4px;
  border-radius: 9px; background: var(--p-badge-warn-background, var(--t-warn-bright)); color: var(--t-on-color);
  font-size: .68rem; font-weight: 700; line-height: 17px; text-align: center;
  pointer-events: none;
}
.topbar-count.danger { background: var(--p-badge-danger-background, var(--t-danger-solid)); }
/* аватар — та же цель 40×40, но фирменный круг с инициалами */
.topbar-btn.avatar-btn { background: var(--t-primary-soft); color: var(--t-on-color); font-size: 0.8rem; font-weight: 700; }
.topbar-btn.avatar-btn:hover { background: var(--t-primary-solid); }
@media (max-width: 800px) {
  /* колонка — выдвижная панель (openspec: adaptive-layout): прибита к левому краю
     поверх контента, скрыта сдвигом, «Меню» выдвигает; содержимое занимает всю ширину */
  .sidebar {
    position: fixed; left: 0; top: 0; bottom: 0; width: 230px; z-index: 60;
    transform: translateX(-105%); transition: transform 0.2s ease;
  }
  .sidebar.open { transform: translateX(0); box-shadow: 0 8px 24px rgba(var(--t-shadow-rgb), .3); }
  .menu-overlay { position: fixed; inset: 0; z-index: 50; background: rgba(var(--t-shadow-rgb), .45); }
  /* «наверх» живёт на слое окон и оказался бы поверх затемнения открытого меню */
  .menu-open :deep(.p-scrolltop) { visibility: hidden; }
}
</style>

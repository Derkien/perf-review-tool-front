import { createRouter, createWebHashHistory, type RouteLocationGeneric } from 'vue-router'
import { useAuth } from '../stores/auth'
import { setUnauthorizedHandler } from '../api/client'
import { ADMIN_ENTRY_PERMS } from '../layouts/adminMenu'
import { homeForAuth } from '../layouts/breadcrumbs'
import { watchForeignEntries } from '../composables/useBack'
import { resolveDeepLink } from './deepLink'

// реализация живёт в breadcrumbs.ts (первая крошка — на стартовую страницу пользователя)
export { homeForAuth }

const Login = () => import('../views/LoginView.vue')
const Layout = () => import('../layouts/AppLayout.vue')

// доступ к разделу по пермишену (fixes5): мета.role больше не используется;
// эндпоинты без пермишена доступны любому аутентифицированному (свои данные)
const routes = [
  { path: '/login', component: Login },
  {
    path: '/',
    component: Layout,
    children: [
      { path: '', redirect: '/dashboard' },
      { path: 'dashboard', component: () => import('../views/CycleDashboardView.vue'),
        meta: { perm: 'ROLE_R_DASHBOARD' } },
      { path: 'staff', component: () => import('../views/StaffListView.vue'),
        meta: { perm: 'ROLE_R_STAFF' } },
      { path: 'staff/:id/:tab(overview|comp|pay|eff|review)?', component: () => import('../views/EmployeeCardView.vue') },
      { path: 'my-review', component: () => import('../views/MyReviewView.vue') },
      // хаб заданий (переоценка, селф-ревью, оценка коллег); старый адрес — редирект
      { path: 'assessments', component: () => import('../views/AssessmentsView.vue') },
      // анкеты ассесментов — отдельный раздел (приёмка 23.12): обзор руководителя;
      // данные ограничивает сервер (подчинённые, админу — все)
      { path: 'questionnaires', component: () => import('../views/QuestionnairesView.vue') },
      // реестр «Анкеты цикла» (change self-review-acceptance) — верхний уровень, не
      // /admin/…: разделом пользуются руководители без админ-права, срез строк делает
      // сервер (подчинённые; держателю ROLE_R_SELF_REVIEWS — все); без meta.perm —
      // как /questionnaires: видимость ведут меню (managerOnly) и сервер (403)
      { path: 'self-reviews', component: () => import('../views/SelfReviewsView.vue') },
      // история сессии ассесмента (change session-history, приказ 22.12 order:21):
      // агрегирующая лента всех действий сессии — верхний уровень (не /admin/…),
      // доступ — право управления матрицами (Ф2: без права страницы и запроса нет)
      { path: 'sessions/:id', component: () => import('../views/SessionHistoryView.vue'),
        meta: { perm: 'ROLE_U_COMPETENCY_MATRIX' } },
      { path: 'peer-review', redirect: '/assessments' },
      { path: 'calibration', component: () => import('../views/CalibrationListView.vue'),
        meta: { perm: 'ROLE_V_REVIEW_RESULT' } },
      { path: 'calibration/:id', component: () => import('../views/CalibrationSessionView.vue'),
        meta: { perm: 'ROLE_V_REVIEW_RESULT' } },
      // мастер черновика калибровочной сессии (change calibration-session-management):
      // ступень — третий сегмент адреса; черновик открывается на подтверждённом этапе
      // (его помнит сервер); создавать сессию можно только отсюда
      { path: 'calibration/drafts/:id/:step(\\w+)?',
        component: () => import('../components/CalibrationDraftWizard.vue'),
        meta: { perm: 'ROLE_C_CALIBRATION' } },
      { path: 'decisions', component: () => import('../views/DecisionsView.vue'),
        meta: { perm: 'ROLE_R_DECISION_ANY' } },
      { path: 'nominations', component: () => import('../views/NominationsView.vue'),
        meta: { perm: 'ROLE_R_NOMINATION' } },
      // импорт данных: /imports — единая точка входа (загрузка + одна таблица пакетов
      // всех направлений, change ui-rules-guard), /imports/<тип> — страница направления,
      // /imports/<тип>/<id> — страница пакета (мастер импорта; «Сущность — отдельная
      // страница»). Реестр пакетов читают и импортёры, и аудит (право раньше списка)
      { path: 'imports', component: () => import('../views/ImportsView.vue'),
        meta: { perm: ['ROLE_C_IMPORT', 'ROLE_R_AUDIT'] } },
      { path: 'imports/:type', component: () => import('../views/ImportDirectionView.vue'),
        meta: { perm: ['ROLE_C_IMPORT', 'ROLE_R_AUDIT'] } },
      { path: 'imports/:type/:id', component: () => import('../views/ImportBatchView.vue'),
        meta: { perm: ['ROLE_C_IMPORT', 'ROLE_R_AUDIT'] } },
      // старые адреса реестра пакетов — единый раздел «Импорт данных» (change
      // ui-rules-guard): список — в перечень; карточка — по типу пакета (тип резолвит
      // один запрос до монтирования — vue-router async redirect не ждёт, guard ждёт);
      // нечитаемый пакет — перечень своего раздела
      { path: 'admin/incoming', redirect: { path: '/imports' } },
      { path: 'admin/incoming/:id',
        component: () => import('../views/ImportsView.vue'),
        beforeEnter: async (to: RouteLocationGeneric) => {
          const { incomingApi } = await import('../api/endpoints')
          const id = Number(to.params.id)
          try {
            const batch = await incomingApi.card(id)
            return `/imports/${batch.type}/${id}`
          } catch {
            return '/imports'
          }
        } },
      // третий сегмент — сущность внутри раздела: запуск (/admin/reassessment/12,
      // мастер запуска — /admin/reassessment/new)
      { path: 'admin/:section?/:id?',
        // подразделы админки — URL-роуты (/admin/dictionaries…): рефреш сохраняет
        // раздел; вкладки имеют собственные права, вход — по любому из списка
        component: () => import('../views/AdminView.vue'),
        meta: { perm: ADMIN_ENTRY_PERMS } },
      { path: 'notifications', component: () => import('../views/NotificationsView.vue') },
      // журнал ошибок сессии (openspec: error-journal) — любому вошедшему
      { path: 'errors', component: () => import('../views/ErrorLogView.vue') },
      // «Мои права» (change access-role-cards) — страница профиля, любому вошедшему;
      // вход — кнопка в шапке рядом с «Выйти» (Н11), пункта в меню нет
      { path: 'my-rights', component: () => import('../views/MyRightsView.vue') },
      // FAQ (change faq, приказ 22.12 order:87): мини-гайды с поиском и ссылками на
      // разделы — любому вошедшему; статьи с меткой аудитории фильтрует view (Ф2)
      { path: 'faq/:id?', component: () => import('../views/FaqView.vue') },
    ],
  },
]

const router = createRouter({ history: createWebHashHistory(), routes })
// чужая запись истории (адрес сменил браузер): возврат крошкой не врёт (useBack)
watchForeignEntries(router)

// протухший токен/сброс авторизации — клиент дропает localStorage, здесь чистится
// pinia-стор и происходит переход; без хендлера пользователь оставался на странице
// с уведомлениями вместо редиректа (guard пускает на /login только при !isAuthed)
setUnauthorizedHandler(() => {
  useAuth().logout()
  void router.push('/login')
})

// трек навигации для админ-аналитики (тихий, не блокирует и не ломает выход)
router.afterEach((to) => {
  document.getElementById('fatal-error')?.remove()
  const token = localStorage.getItem('token')
  if (!token) return
  import('../api/endpoints').then(({ postActivity }) =>
    postActivity({ type: 'page-view', section: to.path, detail: { to: to.fullPath } }),
  )
})

router.beforeEach(async (to) => {
  const auth = useAuth()
  // диплинк приёмки (?as=<email>&role=<роль>): вход под нужным пользователем и раздел
  // ссылки (П6) — до проверок авторизации, дальше guard идёт по обычным правилам
  const deep = await resolveDeepLink(to, auth, () => homeForAuth(auth.can))
  if (deep !== null) return deep
  // прямая ссылка без авторизации: исходный путь возвращается после логина
  if (to.path !== '/login' && !auth.isAuthed) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  if (to.path === '/login' && auth.isAuthed) {
    const redirect = typeof to.query.redirect === 'string' && to.query.redirect.startsWith('/')
      ? to.query.redirect : null
    return redirect || homeForAuth(auth.can)
  }
  // старая сессия без пермишенов — обновляем me (там теперь список прав)
  if (auth.isAuthed && !Array.isArray(auth.me?.permissions)) await auth.ensurePermissions()
  // раздел закрыт без пермишена → перечитываем me (роль могли снять или выдать, пока
  // пользователь сидел в системе — приказ 22.12, order:92: без перелогина) и повторяем
  // проверку; не пустило — домашняя страница (никаких красных экранов). Право раньше
  // запроса (Ф2): до монтирования раздела данные не запрашиваются.
  // perm может быть массивом — доступ при любом из списка (вкладки /admin)
  const perm = to.meta?.perm as string | string[] | undefined
  const required = Array.isArray(perm) ? perm : perm ? [perm] : []
  if (required.length && !required.some((p) => auth.can(p))) {
    await auth.refreshMe()
    if (!required.some((p) => auth.can(p))) return homeForAuth(auth.can)
  }
})

export default router

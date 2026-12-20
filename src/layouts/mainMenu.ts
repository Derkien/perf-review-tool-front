import { reactive } from 'vue'
import { ADMIN_ENTRY_PERMS, MENU_GROUPS, SECTION_LABELS, type MenuSection } from './adminMenu'

/**
 * Единая левая колонка меню всей системы (change ui-rules-guard; заказчик 20.12:
 * «сделай просто выведи все слева разделы… сгруппируй все в конце концов разделы
 * системы… чтобы они были понятны и относились друг к другу»): отдельной админ-зоны
 * нет — группы по смыслу, видимость пункта и группы — по правам (auth.can).
 * Референсы (К8): GitLab (админ-разделы в том же сайдбаре, скрыты без прав), Grafana 9.5
 * («groups related tools together», крошки и сайдбар — одно дерево), NN/g (крошки
 * дополняют глобальную навигацию, а не заменяют её).
 */
export type MainMenuItem = {
  to: string
  label: string
  /** право пункта — одно или любое из списка; нет — всем вошедшим */
  perm?: string | string[]
  /** пункт виден ещё и руководителям с подчинёнными (права на обзор может не быть) */
  managerOnly?: boolean
  /** счётчик пункта — ключ menuCounters; значения выставляет layout */
  counter?: keyof typeof menuCounters
  /** ключ раздела админки: подпись и права — из adminMenu (один источник),
   *  подсветка — по разделу URL */
  section?: string
  /** пункт — агрегат входа (любое право админки), за отдельный код не отвечает:
   *  в перечне «Где действует» не перечисляется (domain/rights) */
  entryOnly?: boolean
}

export type MainMenuGroup = { key: string; title: string; icon: string; items: MainMenuItem[] }

/** счётчики пунктов меню: обновляет layout (поллинг, событие массовых действий) */
export const menuCounters = reactive({ assignmentsOpen: 0, registryAttention: 0 })

/** разделы админки по ключу: права и подписи живут в adminMenu — здесь раскладка по группам */
const ADMIN_SECTIONS: Record<string, MenuSection> = Object.fromEntries(
  MENU_GROUPS.flatMap((g) => g.sections).map((s) => [s.key, s]))

const adminItem = (key: string, overrides: Partial<MainMenuItem> = {}): MainMenuItem => ({
  to: `/admin/${key}`,
  label: SECTION_LABELS[key] ?? key,
  perm: ADMIN_SECTIONS[key]?.perm,
  section: key,
  ...overrides,
})

/** рабочий поток: ежедневное сверху, порядок — по частоте использования (ресерч §2б) */
const USER_GROUPS: MainMenuGroup[] = [
  { key: 'overview', title: 'Обзор', icon: 'pi pi-home', items: [
    { to: '/dashboard', label: 'Дашборд цикла', perm: 'ROLE_R_DASHBOARD' },
    { to: '/my-review', label: 'Моё ревью' },
  ] },
  { key: 'my-assessment', title: 'Моя оценка', icon: 'pi pi-star', items: [
    { to: '/assessments', label: 'Оценки', counter: 'assignmentsOpen' },
    // анкеты — рядом с оценками, не на странице «Сотрудники» (заказчик:
    // «Отдельно сотрудники, отдельно анкеты асессментов»); обзор руководителя
    { to: '/questionnaires', label: 'Анкеты ассесментов', managerOnly: true,
      perm: 'ROLE_U_COMPETENCY_REASSESSMENT' },
    { to: '/calibration', label: 'Калибровки', perm: 'ROLE_V_REVIEW_RESULT' },
  ] },
  { key: 'management', title: 'Решения руководителя', icon: 'pi pi-wallet', items: [
    { to: '/decisions', label: 'Решения и бюджет', perm: 'ROLE_R_DECISION_ANY' },
    { to: '/nominations', label: 'Номинации', perm: 'ROLE_R_NOMINATION' },
  ] },
  { key: 'organisation', title: 'Организация', icon: 'pi pi-users', items: [
    { to: '/staff', label: 'Сотрудники', perm: 'ROLE_R_STAFF' },
  ] },
  // один поток кадровых данных: загрузил → пакет пришёл/обработан → событие ждёт решения
  { key: 'data', title: 'Данные и импорт', icon: 'pi pi-download', items: [
    // единая точка входа в импорт (change ui-rules-guard): реестр пакетов читают
    // и импортёры, и аудит — право на пункте, не на группе
    { to: '/imports', label: 'Импорт данных', perm: ['ROLE_C_IMPORT', 'ROLE_R_AUDIT'] },
    adminItem('hr-decisions'),
  ] },
  // «что мне пришло» + «что система отправила всем» — одна тема доставленных сообщений
  { key: 'notifications', title: 'Уведомления', icon: 'pi pi-bell', items: [
    { to: '/notifications', label: 'Уведомления' },
    adminItem('notifications'), adminItem('notification-kinds'), adminItem('outbox'),
  ] },
]

/** конфигурация и журналы — админский блок ниже рабочего потока (GitLab-паттерн) */
const ADMIN_NAV: MainMenuGroup[] = [
  { key: 'admin-cycle', title: 'Админ: цикл', icon: 'pi pi-cog', items: [
    // запуск цикла — вход потока цикла (change cycle-launch)
    adminItem('cycle-launch'), adminItem('settings'), adminItem('rules')] },
  { key: 'admin-competencies', title: 'Админ: компетенции', icon: 'pi pi-briefcase', items: [
    // значок нерешённых вопросов реестра: вход сразу к проблемным матрицам
    adminItem('schemas', { counter: 'registryAttention' }), adminItem('types'),
    adminItem('dictionaries'), adminItem('schemas-coverage'), adminItem('assessors')] },
  { key: 'admin-assessments', title: 'Админ: ассесменты', icon: 'pi pi-refresh', items: [
    adminItem('reassessment'), adminItem('assessment-sessions'), adminItem('assignments')] },
  // конфигурация процессов: схемы переходов — любому, кто входит в админку
  { key: 'admin-processes', title: 'Админ: процессы', icon: 'pi pi-share-alt', items: [
    adminItem('state-machines', { perm: ADMIN_ENTRY_PERMS, entryOnly: true })] },
  // справочники предприятия: структура, подразделения, должности (права — adminMenu)
  { key: 'admin-organisation', title: 'Админ: организация', icon: 'pi pi-sitemap', items: [
    adminItem('org-scheme'), adminItem('org-structure'), adminItem('positions'), adminItem('amt')] },
  // учётки, роли и матрица прав — тема «доступ» (Datadog: Identity & Accounts / Access)
  { key: 'admin-access', title: 'Админ: доступ', icon: 'pi pi-user-edit', items: [
    adminItem('users'), adminItem('rights')] },
  // журналы собраны вместе (GitLab/Datadog): действия, правки, переходы, ошибки сессии
  { key: 'journals', title: 'Журналы и аудит', icon: 'pi pi-history', items: [
    adminItem('activity'), adminItem('audit'), adminItem('transitions-journal'),
    { to: '/errors', label: 'Журнал ошибок' }] },
]

/** Всё меню системы — один источник для колонки (AppLayout) и перечня
 *  «Где действует» (domain/rights) */
export const SYSTEM_MENU: MainMenuGroup[] = [...USER_GROUPS, ...ADMIN_NAV]

/**
 * Меню по правам: пункт виден со своим правом (одно или любое из списка); у раздела
 * админки — ещё все права чтения раздела (право раньше списка); managerOnly пункт
 * виден ещё и руководителям с подчинёнными (анкеты — обзор руководителя). Группа без
 * доступных пунктов не показывается.
 */
export function visibleGroups(can: (perm: string) => boolean,
                              hasSubordinates = false): MainMenuGroup[] {
  const shown = (i: MainMenuItem) => {
    const byPerm = !i.perm || (Array.isArray(i.perm) ? i.perm.some((p) => can(p)) : can(i.perm))
    if (!byPerm) return i.managerOnly === true && hasSubordinates
    const section = i.section ? ADMIN_SECTIONS[i.section] : undefined
    return (section?.reads ?? []).every((p) => can(p))
  }
  return SYSTEM_MENU
    .map((g) => ({ ...g, items: g.items.filter(shown) }))
    .filter((g) => g.items.length)
}

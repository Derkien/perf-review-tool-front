import { reactive } from 'vue'
import { ADMIN_ENTRY_PERMS, MENU_GROUPS, SECTION_LABELS, type MenuSection } from './adminMenu'

/**
 * Единая левая колонка меню всей системы (change ui-rules-guard; заказчик 20.12:
 * «сделай просто выведи все слева разделы… сгруппируй все в конце концов разделы
 * системы… чтобы они были понятны и относились друг к другу»). Две зоны в одной
 * колонке (заказчик 21.12, Н7: «есть какая-то совсем прям административная история…
 * а есть, которые относятся именно к функционалу»): функционал сверху, ниже —
 * подпись-зона «Администрирование» и админ-группы; префикса «Админ:» у групп нет.
 * Референсы (К8): GitLab (заголовки секций и админ-разделы в том же сайдбаре,
 * скрыты без прав), Ant Design Pro (подписи секций сайдбара), Grafana 9.5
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

/** подпись-зона «Администрирование» (Н7): не группа (не раскрывается) и не пункт
 *  (без адреса и команды, disabled) — в подсветке, scrollIntoView и подсчёте групп
 *  не участвует; поэтому её нет в SYSTEM_MENU — колонку собирает visibleColumn().
 *  Показывается только тем, у кого есть доступная админ-группа. */
export const ADMIN_ZONE = { key: 'admin-zone', title: 'Администрирование' }

export type MenuZone = typeof ADMIN_ZONE & { zone: true }
export type MenuColumnEntry = MainMenuGroup | MenuZone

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

/** функциональная зона: ежедневное сверху, порядок — по частоте использования (ресерч §2б) */
const FUNCTIONAL_GROUPS: MainMenuGroup[] = [
  { key: 'overview', title: 'Обзор', icon: 'pi pi-home', items: [
    { to: '/dashboard', label: 'Дашборд цикла', perm: 'ROLE_R_DASHBOARD' },
    // «Моё ревью» — не пункт меню (Н9; заказчик 21.12: «Моё ревью это вообще вот уже
    // херота, которую нужно из меню как бы вытащить… Эта форма является частью
    // процесса performance ревью»): форма остаётся на /my-review — вход заданием
    // из хаба «Оценки» (и диплинками из уведомлений)
  ] },
  { key: 'assessments', title: 'Оценки', icon: 'pi pi-star', items: [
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
  { key: 'cycle', title: 'Цикл ревью', icon: 'pi pi-cog', items: [
    // запуск цикла — вход потока цикла (change cycle-launch)
    adminItem('cycle-launch'), adminItem('settings'), adminItem('rules'),
    // реестр «Анкеты цикла» (change self-review-acceptance): руководитель с
    // подчинёнными видит пункт без права — срез анкет делает сервер; адрес —
    // верхний уровень (/self-reviews), админ-гейт роутера туда не пускает без прав
    { to: '/self-reviews', label: 'Анкеты цикла', perm: 'ROLE_R_SELF_REVIEWS',
      managerOnly: true },
  ] },
  { key: 'competencies', title: 'Компетенции', icon: 'pi pi-briefcase', items: [
    // значок нерешённых вопросов реестра: вход сразу к проблемным матрицам
    adminItem('schemas', { counter: 'registryAttention' }), adminItem('types'),
    adminItem('schemas-coverage'), adminItem('assessors')] },
  { key: 'reassessments', title: 'Ассесменты', icon: 'pi pi-refresh', items: [
    adminItem('reassessment'), adminItem('assessment-sessions'), adminItem('assignments')] },
  // один поток кадровых данных: загрузил → пакет пришёл/обработан → событие ждёт решения
  { key: 'imports', title: 'Импорт данных', icon: 'pi pi-download', items: [
    // единая точка входа в импорт (change ui-rules-guard): реестр пакетов читают
    // и импортёры, и аудит — право на пункте, не на группе
    { to: '/imports', label: 'Импорт данных', perm: ['ROLE_C_IMPORT', 'ROLE_R_AUDIT'] },
    adminItem('hr-decisions'),
  ] },
  { key: 'organisation', title: 'Организация', icon: 'pi pi-users', items: [
    { to: '/staff', label: 'Сотрудники', perm: 'ROLE_R_STAFF' },
  ] },
  // справка и мини-гайды (change faq, приказ 22.12 order:87): раздел FAQ — всем
  // вошедшим; статьи с меткой аудитории видит только адресованная роль (Ф2).
  // Помощь — внизу функциональной зоны (Notion/GitLab: help в хвосте сайдбара)
  { key: 'help', title: 'Помощь', icon: 'pi pi-question-circle', items: [
    { to: '/faq', label: 'FAQ' },
  ] },
  // страница уведомлений пользователя — по колокольчику шапки, пункта в меню нет
  // (приказ 22.12, order:9–11: «вот эти два слева в меню не надо» — /notifications и
  // /errors; подсветка пункта при переходе с колокольчика не нужна)
]

/** зона администрирования (Н7): конфигурация и учёт системы — ниже подписи-зоны
 *  «Администрирование» (GitLab-паттерн заголовков секций) */
const ADMIN_GROUPS: MainMenuGroup[] = [
  // справочники предприятия — единая настраиваемая часть системы (заказчик 21.12:
  // «Справочники это единая как бы часть системы настраиваемая… Раздел лежит в
  // административной части»), не вложение компетенций (Н8)
  { key: 'dictionaries', title: 'Справочники', icon: 'pi pi-database', items: [
    adminItem('dictionaries'), adminItem('positions'), adminItem('amt')] },
  // справочники предприятия: структура, подразделения (права — adminMenu)
  { key: 'org-structure', title: 'Организационная структура', icon: 'pi pi-sitemap', items: [
    adminItem('org-scheme'), adminItem('org-structure')] },
  // учётки, роли и матрица прав — тема «доступ» (Datadog: Identity & Accounts / Access)
  { key: 'access', title: 'Доступ', icon: 'pi pi-user-edit', items: [
    adminItem('users'), adminItem('rights'),
    // карточки ролей: что собралось под ролью (change access-role-cards)
    adminItem('roles'),
    // сессии и устройства (change auth-sessions-admin) — безопасность входов
    adminItem('sessions')] },
  // журналы собраны вместе (GitLab/Datadog): действия, правки, переходы
  // («Журнал, аудит, окей» — заказчик 21.12); журнал ошибок — раздел /errors без
  // пункта меню (приказ 22.12: кнопка со счётчиком в шапке)
  { key: 'journals', title: 'Журналы и аудит', icon: 'pi pi-history', items: [
    adminItem('activity'), adminItem('audit'), adminItem('transitions-journal')] },
  // уведомления — админ-зона (приказ 22.12, order:9: «Журнал уведомлений
  // административная история, виды уведомлений тоже, лог рассылки тоже»)
  { key: 'notifications', title: 'Уведомления', icon: 'pi pi-bell', items: [
    adminItem('notifications'), adminItem('notification-kinds'), adminItem('outbox')] },
  // конфигурация процессов: схемы переходов — любому, кто входит в админку
  { key: 'processes', title: 'Процессы', icon: 'pi pi-share-alt', items: [
    adminItem('state-machines', { perm: ADMIN_ENTRY_PERMS, entryOnly: true })] },
]

/** Всё меню системы — один источник для перечня «Где действует» (domain/rights);
 *  колонку с зонами собирает visibleColumn() */
export const SYSTEM_MENU: MainMenuGroup[] = [...FUNCTIONAL_GROUPS, ...ADMIN_GROUPS]

/**
 * Меню по правам: пункт виден со своим правом (одно или любое из списка); у раздела
 * админки — ещё все права чтения раздела (право раньше списка); managerOnly пункт
 * виден ещё и руководителям с подчинёнными (анкеты — обзор руководителя). Группа без
 * доступных пунктов не показывается.
 */
function visibleOf(list: MainMenuGroup[], can: (perm: string) => boolean,
                   hasSubordinates: boolean): MainMenuGroup[] {
  const shown = (i: MainMenuItem) => {
    const byPerm = !i.perm || (Array.isArray(i.perm) ? i.perm.some((p) => can(p)) : can(i.perm))
    if (!byPerm) return i.managerOnly === true && hasSubordinates
    const section = i.section ? ADMIN_SECTIONS[i.section] : undefined
    return (section?.reads ?? []).every((p) => can(p))
  }
  return list
    .map((g) => ({ ...g, items: g.items.filter(shown) }))
    .filter((g) => g.items.length)
}

/** плоское меню без зон: перечень «Где действует» и контракты навигации */
export function visibleGroups(can: (perm: string) => boolean,
                              hasSubordinates = false): MainMenuGroup[] {
  return visibleOf(SYSTEM_MENU, can, hasSubordinates)
}

/**
 * Колонка меню по правам (Н7): функциональные группы, между зонами — подпись-зона
 * «Администрирование», затем админ-группы. Зона — подпись, не группа: не раскрывается,
 * подсветки и адреса у неё нет (рендер — AppLayout.vue, элемент disabled в модели
 * PanelMenu). Показываем её только при наличии доступной админ-группы — подпись
 * без содержимого под ней вводила бы в заблуждение.
 */
export function visibleColumn(can: (perm: string) => boolean,
                              hasSubordinates = false): MenuColumnEntry[] {
  const functional = visibleOf(FUNCTIONAL_GROUPS, can, hasSubordinates)
  const admin = visibleOf(ADMIN_GROUPS, can, hasSubordinates)
  return admin.length ? [...functional, { ...ADMIN_ZONE, zone: true }, ...admin] : functional
}

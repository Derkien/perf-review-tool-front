import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuth } from '../stores/auth'

/**
 * Раздел админки: адрес — /admin/<key>; страницы с подразделами в адресе
 * («Схемы переходов»: /admin/state-machines/<машина>) подсвечены пунктом своего
 * раздела — совпадением раздела URL с ключом.
 */
export type MenuSection = {
  key: string
  label: string
  /** право пункта — одно или любое из списка; нет — любому, кто входит в админку */
  perm?: string | string[]
  /** чтение данных раздела — обязательно каждое: раздел виден тому, кто вправе читать его
   *  содержимое, а не только действовать в нём (право раньше списка) */
  reads?: string[]
}

const section = (key: string, label: string, perm?: string | string[], reads?: string[]): MenuSection => ({
  key, label, perm, reads,
})

/** подпись раздела на странице (AdminView); пункты меню — label в группах ниже.
 *  Заголовок страницы админки не печатают разделы, несущие свой: «Схемы переходов»
 *  (страница машины — с крошкой назад) и мастер запуска */
export const SECTION_LABELS: Record<string, string> = {
  users: 'Пользователи и роли', rights: 'Права доступа', roles: 'Роли',
  sessions: 'Сессии и устройства',
  'cycle-launch': 'Запуски циклов',
  settings: 'Настройки цикла', rules: 'Правила повышений',
  schemas: 'Матрицы компетенций', types: 'Типы компетенций', dictionaries: 'Справочники',
  'org-scheme': 'Схема оргструктуры', 'org-structure': 'Подразделения',
  positions: 'Должности', amt: 'Должности АМТ',
  'schemas-coverage': 'Покрытие схем', assessors: 'Оценивающие',
  reassessment: 'Запуски', 'assessment-sessions': 'Ассесмент-сессии', assignments: 'Задания',
  'state-machines': 'Схемы переходов',
  'transitions-journal': 'Журнал переходов',
  activity: 'Действия пользователей', audit: 'Аудит изменений',
  'hr-decisions': 'Решения по событиям',
  notifications: 'Журнал уведомлений', 'notification-kinds': 'Виды уведомлений',
  outbox: 'Лог рассылки',
}

/** раздел админки по адресу — второй сегмент пути (/admin/<section>[/…]) */
export const adminSectionOf = (path: string) => path.match(/^\/admin\/([^/?#]+)/)?.[1]

// группы меню по цели (03-UI-DESIGN §7); порядок разделов — по группам
export const MENU_GROUPS: { key: string; title: string; icon: string; sections: MenuSection[] }[] = [
  { key: 'access', title: 'Доступ', icon: 'pi pi-user-edit',
    // раздел видит тот, кто вправе читать его данные (право раньше списка): пользователи —
    // право чтения пользователей; права, схема и подразделения, настройки и правила —
    // право настроек (уровни — справочник в разделе «Схема оргструктуры»)
    sections: [section('users', 'Пользователи и роли', 'ROLE_R_USERS'),
      // сессии и устройства (change auth-sessions-admin): входы с устройств и
      // разлогин — админская функция безопасности, пользователю не показывается
      section('sessions', 'Сессии и устройства', 'ROLE_R_USER_SESSIONS'),
      section('rights', 'Права доступа', 'ROLE_U_SETTINGS'),
      // роли — сущность: список → карточка (/admin/roles/<код>) с составом роли
      // и пересечениями (change access-role-cards); то же право матрицы доступа
      section('roles', 'Роли', 'ROLE_U_SETTINGS'),
      section('org-scheme', 'Схема оргструктуры', 'ROLE_U_SETTINGS'),
      section('org-structure', 'Подразделения', 'ROLE_U_SETTINGS'),
      // справочники должностей (change position-dictionaries): внутренние должности
      // со ставками и должности АМТ — пополняет то же право, что импорт; читаются —
      // за правом чтения персонала (список должностей, коды и уровни АМТ): нужно оба,
      // иначе вход в раздел — отказы чтения
      section('positions', 'Должности', 'ROLE_C_IMPORT', ['ROLE_R_STAFF']),
      section('amt', 'Должности АМТ', 'ROLE_C_IMPORT', ['ROLE_R_STAFF'])] },
  { key: 'cycle', title: 'Цикл ревью', icon: 'pi pi-cog',
    sections: [
      // запуск цикла — вход потока цикла (change cycle-launch): цикл создаётся
      // только мастером раздела, дашборд ведёт им же созданные циклы
      section('cycle-launch', 'Запуски циклов', 'ROLE_C_CYCLE'),
      section('settings', 'Настройки цикла', 'ROLE_U_SETTINGS'),
      section('rules', 'Правила повышений', 'ROLE_U_SETTINGS')] },
  { key: 'competencies', title: 'Компетенции', icon: 'pi pi-briefcase', sections: [
    section('schemas', 'Матрицы компетенций', 'ROLE_U_COMPETENCY_MATRIX'),
    section('types', 'Типы компетенций', 'ROLE_U_COMPETENCY_MATRIX'),
    section('dictionaries', 'Справочники', 'ROLE_U_COMPETENCY_MATRIX'),
    section('schemas-coverage', 'Покрытие схем', 'ROLE_U_COMPETENCY_MATRIX'),
    // перечень оценивающих (сотрудник × версия × тип) — то же право, что реестр
    // ответственных версии (change competency-wave-followups)
    section('assessors', 'Оценивающие', 'ROLE_U_COMPETENCY_MATRIX')] },
  { key: 'assessments', title: 'Оценки', icon: 'pi pi-star', sections: [
    section('reassessment', 'Запуски', 'ROLE_U_COMPETENCY_REASSESSMENT'),
    section('assessment-sessions', 'Ассесмент-сессии', 'ROLE_U_COMPETENCY_REASSESSMENT'),
    section('assignments', 'Задания', 'ROLE_U_ASSIGNMENTS')] },
  // стейт-машины — два раздела (заказчик 17.12: журнал отдельно, схемы отдельно):
  // журнал — за правом аудита (право раньше списка), схемы — всем, кто входит в админку;
  // машины — плитками обзора из каталога, меню при росте числа машин не меняется.
  // Пункт подсвечен на всех страницах раздела: стандартный матч «раздел URL = ключ»
  { key: 'state-machines', title: 'Стейт-машины', icon: 'pi pi-share-alt', sections: [
    section('transitions-journal', 'Журнал переходов', 'ROLE_R_AUDIT'),
    section('state-machines', 'Схемы переходов')] },
  // «Один раздел — одна информация» (заказчик 20.12; ui-design-system «Раздел — одна
  // таблица»): бывшие «Активность и аудит» — два журнала за двумя правами, два раздела;
  // кадровые пакеты — единый раздел «Импорт данных» (/imports), ждущие решения —
  // отдельный раздел за правом настроек
  { key: 'control', title: 'Контроль', icon: 'pi pi-history', sections: [
    section('activity', 'Действия пользователей', 'ROLE_R_ACTIVITY'),
    section('audit', 'Аудит изменений', 'ROLE_R_AUDIT'),
    section('hr-decisions', 'Решения по событиям', 'ROLE_U_SETTINGS')] },
  // уведомления: что и кому отправляет система (каталог видов, реестр, журнал рассылки)
  // — за правом журнала рассылки; каталог и реестр — два раздела
  { key: 'notifications', title: 'Уведомления', icon: 'pi pi-bell', sections: [
    section('notifications', 'Журнал уведомлений', 'ROLE_R_DELIVERY_LOG'),
    section('notification-kinds', 'Виды уведомлений', 'ROLE_R_DELIVERY_LOG'),
    section('outbox', 'Лог рассылки', 'ROLE_R_DELIVERY_LOG')] },
]

/** Вход в админку — любое право разделов (пункт меню и роут берут список отсюда,
 *  один источник). Разделы без права («Схемы переходов») — всем, кто уже вошёл. */
export const ADMIN_ENTRY_PERMS: string[] = [...new Set(MENU_GROUPS
  .flatMap((g) => g.sections.flatMap((s) => (typeof s.perm === 'string' ? [s.perm] : s.perm ?? []))))]

export function useAdminMenu() {
  const auth = useAuth()
  const route = useRoute()
  const can = (perm: string | string[]) =>
    typeof perm === 'string' ? auth.can(perm) : perm.some((p) => auth.can(p))
  /** право пункта — любое из своих, права чтения — все */
  const shown = (s: MenuSection) => (!s.perm || can(s.perm)) && (s.reads ?? []).every((p) => auth.can(p))
  /** ключи доступных разделов (панели админки и fallback «чужой URL → первый доступный») */
  const sections = computed(() => MENU_GROUPS
    .flatMap((g) => g.sections)
    .filter(shown)
    .map((s) => s.key)
    // страницы внутри раздела не разделяют ключ с ним самим — уникальность ключей
    .filter((key, i, all) => all.indexOf(key) === i))
  // группа без доступных пользователю разделов не показывается
  const groups = computed(() => MENU_GROUPS
    .map((g) => ({ ...g, sections: g.sections.filter(shown) }))
    .filter((g) => g.sections.length))
  /** активный раздел — параметр пути; недоступный/чужой — первый доступный */
  const sectionKey = computed(() => {
    const sec = String(route.params?.section || '')
    return sections.value.includes(sec) ? sec : sections.value[0]
  })
  return { sections, groups, section: sectionKey }
}

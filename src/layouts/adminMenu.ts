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
}

const section = (key: string, label: string, perm?: string | string[]): MenuSection => ({
  key, label, perm,
})

/** подпись раздела на странице (AdminView); пункты меню — label в группах ниже.
 *  Заголовок страницы админки не печатают разделы, несущие свой: «Схемы переходов»
 *  (страница машины — с крошкой назад) и мастер запуска */
export const SECTION_LABELS: Record<string, string> = {
  users: 'Пользователи и роли', rights: 'Права доступа',
  settings: 'Настройки цикла', rules: 'Правила повышений',
  schemas: 'Матрицы компетенций', types: 'Типы компетенций', dictionaries: 'Справочники',
  'org-scheme': 'Схема оргструктуры', 'org-structure': 'Подразделения',
  positions: 'Должности', amt: 'Должности АМТ',
  'schemas-coverage': 'Покрытие схем', assessors: 'Оценивающие',
  reassessment: 'Запуски', 'assessment-sessions': 'Ассесмент-сессии', assignments: 'Задания',
  'state-machines': 'Схемы переходов',
  'transitions-journal': 'Журнал переходов',
  activity: 'Действия пользователей', audit: 'Аудит изменений',
  incoming: 'Пакеты импорта', 'hr-decisions': 'Решения по событиям',
  notifications: 'Журнал уведомлений', 'notification-kinds': 'Виды уведомлений',
  outbox: 'Лог рассылки',
}

/** подпись цели внутри админки для кнопок возврата («К …»; ui-rules-guard «Кнопка
 *  „назад“ называет место») — дательный падеж вручную: «К » + название не склоняется
 *  («К журнал уведомлений»). Ключи — те же, что SECTION_LABELS */
export const SECTION_BACK_LABELS: Record<string, string> = {
  users: 'К пользователям и ролям', rights: 'К правам доступа',
  settings: 'К настройкам цикла', rules: 'К правилам повышений',
  schemas: 'К матрицам компетенций', types: 'К типам компетенций', dictionaries: 'К справочникам',
  'org-scheme': 'К схеме оргструктуры', 'org-structure': 'К подразделениям',
  positions: 'К должностям', amt: 'К должностям АМТ',
  'schemas-coverage': 'К покрытию схем', assessors: 'К оценивающим',
  reassessment: 'К запускам', 'assessment-sessions': 'К ассесмент-сессиям', assignments: 'К заданиям',
  'state-machines': 'К схемам переходов',
  'transitions-journal': 'К журналу переходов',
  activity: 'К действиям пользователей', audit: 'К аудиту изменений',
  incoming: 'К пакетам импорта', 'hr-decisions': 'К решениям по событиям',
  notifications: 'К журналу уведомлений', 'notification-kinds': 'К видам уведомлений',
  outbox: 'К логу рассылки',
}

/** раздел админки по адресу — второй сегмент пути (/admin/<section>[/…]) */
export const adminSectionOf = (path: string) => path.match(/^\/admin\/([^/?#]+)/)?.[1]

/** подпись возврата для адреса внутри админки; адрес вне админки — null */
export function adminBackLabel(path: string): string | null {
  const key = adminSectionOf(path)
  return key ? SECTION_BACK_LABELS[key] ?? null : null
}

// группы меню по цели (03-UI-DESIGN §7); порядок разделов — по группам
export const MENU_GROUPS: { key: string; title: string; icon: string; sections: MenuSection[] }[] = [
  { key: 'access', title: 'Доступ', icon: 'pi pi-user-edit',
    // раздел видит тот, кто вправе читать его данные (право раньше списка): пользователи —
    // право чтения пользователей; права, схема и подразделения, настройки и правила —
    // право настроек (уровни — справочник в разделе «Схема оргструктуры»)
    sections: [section('users', 'Пользователи и роли', 'ROLE_R_USERS'),
      section('rights', 'Права доступа', 'ROLE_U_SETTINGS'),
      section('org-scheme', 'Схема оргструктуры', 'ROLE_U_SETTINGS'),
      section('org-structure', 'Подразделения', 'ROLE_U_SETTINGS'),
      // справочники должностей (change position-dictionaries): внутренние должности
      // со ставками и должности АМТ — пополняет то же право, что импорт
      section('positions', 'Должности', 'ROLE_C_IMPORT'),
      section('amt', 'Должности АМТ', 'ROLE_C_IMPORT')] },
  { key: 'cycle', title: 'Цикл ревью', icon: 'pi pi-cog',
    sections: [section('settings', 'Настройки цикла', 'ROLE_U_SETTINGS'),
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
  // кадровые пакеты — список, ждущие решения — отдельный раздел за правом настроек
  { key: 'control', title: 'Контроль', icon: 'pi pi-history', sections: [
    section('activity', 'Действия пользователей', 'ROLE_R_ACTIVITY'),
    section('audit', 'Аудит изменений', 'ROLE_R_AUDIT'),
    section('incoming', 'Пакеты импорта', 'ROLE_R_AUDIT'),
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
  /** ключи доступных разделов (панели админки и fallback «чужой URL → первый доступный») */
  const sections = computed(() => MENU_GROUPS
    .flatMap((g) => g.sections)
    .filter((s) => !s.perm || can(s.perm))
    .map((s) => s.key)
    // страницы внутри раздела не разделяют ключ с ним самим — уникальность ключей
    .filter((key, i, all) => all.indexOf(key) === i))
  // группа без доступных пользователю разделов не показывается
  const groups = computed(() => MENU_GROUPS
    .map((g) => ({ ...g, sections: g.sections.filter((s) => !s.perm || can(s.perm)) }))
    .filter((g) => g.sections.length))
  /** активный раздел — параметр пути; недоступный/чужой — первый доступный */
  const sectionKey = computed(() => {
    const sec = String(route.params?.section || '')
    return sections.value.includes(sec) ? sec : sections.value[0]
  })
  return { sections, groups, section: sectionKey }
}

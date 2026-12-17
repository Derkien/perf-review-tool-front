import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuth } from '../stores/auth'

/**
 * Раздел админки: обычный раздел — /admin/<key>; страницы внутри раздела
 * («Стейт-машины»: журнал и пять типов, openspec entity-state-transitions-journal)
 * несут явный адрес и свой матчер «текущего» пункта.
 */
export type MenuSection = {
  key: string
  label: string
  /** право пункта; нет — любому, кто входит в админку */
  perm?: string
  /** явный адрес пункта; нет — /admin/<key> */
  path?: string
  /** свой матчер «текущий» (страница типа); нет — совпадение раздела URL с ключом */
  current?: (params: { section?: string | string[]; id?: string | string[] }) => boolean
}

const section = (key: string, label: string, perm?: string): MenuSection => ({ key, label, perm })

/** страница типа «Стейт-машин»: /admin/state-machines/<type>, текущая — когда этот тип в адресе */
const machinePage = (label: string, type: string): MenuSection => ({
  key: `sm-${type}`, label,
  path: `/admin/state-machines/${type}`,
  current: (p) => p.section === 'state-machines' && p.id === type,
})

/** подпись раздела на странице (AdminView); пункты меню — label в группах ниже.
 *  У «Стейт-машин» заголовок несёт сам раздел (страница типа — с крошкой назад) */
export const SECTION_LABELS: Record<string, string> = {
  users: 'Пользователи и роли', rights: 'Права доступа',
  settings: 'Настройки цикла', rules: 'Правила повышений',
  schemas: 'Матрицы компетенций', types: 'Типы компетенций', dictionaries: 'Справочники',
  'schemas-coverage': 'Покрытие схем',
  reassessment: 'Запуски', 'assessment-sessions': 'Ассесмент-сессии', assignments: 'Задания',
  'state-machines': 'Стейт-машины',
  activity: 'Активность и аудит', outbox: 'Лог рассылки',
}

// группы меню по цели (03-UI-DESIGN §7); порядок разделов — по группам
export const MENU_GROUPS: { key: string; title: string; icon: string; sections: MenuSection[] }[] = [
  { key: 'access', title: 'Доступ', icon: 'pi pi-user-edit',
    sections: [section('users', 'Пользователи и роли'), section('rights', 'Права доступа')] },
  { key: 'cycle', title: 'Цикл ревью', icon: 'pi pi-cog',
    sections: [section('settings', 'Настройки цикла'), section('rules', 'Правила повышений')] },
  { key: 'competencies', title: 'Компетенции', icon: 'pi pi-briefcase', sections: [
    section('schemas', 'Матрицы компетенций', 'ROLE_U_COMPETENCY_MATRIX'),
    section('types', 'Типы компетенций', 'ROLE_U_COMPETENCY_MATRIX'),
    section('dictionaries', 'Справочники', 'ROLE_U_COMPETENCY_MATRIX'),
    section('schemas-coverage', 'Покрытие схем', 'ROLE_U_COMPETENCY_MATRIX')] },
  { key: 'assessments', title: 'Оценки', icon: 'pi pi-star', sections: [
    section('reassessment', 'Запуски', 'ROLE_U_COMPETENCY_REASSESSMENT'),
    section('assessment-sessions', 'Ассесмент-сессии', 'ROLE_U_COMPETENCY_REASSESSMENT'),
    section('assignments', 'Задания', 'ROLE_U_ASSIGNMENTS')] },
  // схемы стейт-машин живут только в этом разделе; журнал — за правом аудита,
  // схема — всем, кто входит в админку (пункт раздела без права)
  { key: 'state-machines', title: 'Стейт-машины', icon: 'pi pi-share-alt', sections: [
    { key: 'state-machines', label: 'Журнал переходов',
      current: (p) => p.section === 'state-machines' && !p.id },
    machinePage('Ассесмент-сессия', 'assessment_session'),
    machinePage('Цикл ревью', 'review_cycle'),
    machinePage('Версия схемы', 'schema_version'),
    machinePage('Запуск', 'assignment_launch'),
    machinePage('Задание', 'assignment')] },
  { key: 'control', title: 'Контроль', icon: 'pi pi-history',
    sections: [section('activity', 'Активность и аудит'), section('outbox', 'Лог рассылки', 'ROLE_R_DELIVERY_LOG')] },
]

export function useAdminMenu() {
  const auth = useAuth()
  const route = useRoute()
  const can = (perm: string) => auth.can(perm)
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

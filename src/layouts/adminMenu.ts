import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuth } from '../stores/auth'

/** разделы и группы меню админки — один источник для бокового меню (AppLayout) и панелей (AdminView) */
export const SECTION_LABELS: Record<string, string> = {
  users: 'Пользователи и роли', rights: 'Права доступа',
  settings: 'Настройки цикла', rules: 'Правила повышений',
  schemas: 'Матрицы компетенций', types: 'Типы компетенций', dictionaries: 'Справочники',
  'schemas-coverage': 'Покрытие схем',
  reassessment: 'Запуски', 'assessment-sessions': 'Ассесмент-сессии', assignments: 'Задания',
  activity: 'Активность и аудит', outbox: 'Лог рассылки',
}
export const SECTION_PERMS: Record<string, string | undefined> = {
  users: undefined, settings: undefined, schemas: 'ROLE_U_COMPETENCY_MATRIX',
  types: 'ROLE_U_COMPETENCY_MATRIX',
  dictionaries: 'ROLE_U_COMPETENCY_MATRIX',
  'schemas-coverage': 'ROLE_U_COMPETENCY_MATRIX',
  reassessment: 'ROLE_U_COMPETENCY_REASSESSMENT',
  'assessment-sessions': 'ROLE_U_COMPETENCY_REASSESSMENT',
  assignments: 'ROLE_U_ASSIGNMENTS', rules: undefined, activity: undefined,
  outbox: 'ROLE_R_DELIVERY_LOG', rights: undefined,
}
// группы меню по цели (03-UI-DESIGN §7); порядок разделов — по группам
export const MENU_GROUPS: { key: string; title: string; icon: string; sections: string[] }[] = [
  { key: 'access', title: 'Доступ', icon: 'pi pi-user-edit', sections: ['users', 'rights'] },
  { key: 'cycle', title: 'Цикл ревью', icon: 'pi pi-cog', sections: ['settings', 'rules'] },
  { key: 'competencies', title: 'Компетенции', icon: 'pi pi-briefcase',
    sections: ['schemas', 'types', 'dictionaries', 'schemas-coverage'] },
  { key: 'assessments', title: 'Оценки', icon: 'pi pi-star',
    sections: ['reassessment', 'assessment-sessions', 'assignments'] },
  { key: 'control', title: 'Контроль', icon: 'pi pi-history', sections: ['activity', 'outbox'] },
]

export function useAdminMenu() {
  const auth = useAuth()
  const route = useRoute()
  const can = (perm: string) => auth.can(perm)
  const sections = computed(() => Object.keys(SECTION_PERMS)
    .filter((s) => !SECTION_PERMS[s] || can(SECTION_PERMS[s]!)))
  // группа без доступных пользователю разделов не показывается
  const groups = computed(() => MENU_GROUPS
    .map((g) => ({ ...g, sections: g.sections.filter((sec) => sections.value.includes(sec)) }))
    .filter((g) => g.sections.length))
  /** активный раздел — параметр пути; недоступный/чужой — первый доступный */
  const section = computed(() => {
    const sec = String(route.params?.section || '')
    return sections.value.includes(sec) ? sec : sections.value[0]
  })
  return { sections, groups, section }
}

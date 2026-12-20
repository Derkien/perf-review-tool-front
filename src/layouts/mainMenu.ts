import { reactive } from 'vue'
import { ADMIN_ENTRY_PERMS } from './adminMenu'

/**
 * Общее меню приложения — один источник для колонки (AppLayout) и перечня «Где действует»
 * в матрице прав (change access-rights-matrix): пункт виден с правом `perm` (одно или
 * любое из списка), пункт без `perm` — всем вошедшим.
 */
export type MainMenuItem = {
  to: string
  label: string
  icon: string
  perm?: string | string[]
  /** пункт виден ещё и руководителям с подчинёнными (права на обзор может не быть) */
  managerOnly?: boolean
  /** счётчик пункта — ключ menuCounters; значения выставляет layout */
  counter?: keyof typeof menuCounters
}

/** счётчики пунктов меню: обновляет layout (поллинг, событие массовых действий) */
export const menuCounters = reactive({ assignmentsOpen: 0, registryAttention: 0 })

export const MAIN_MENU: MainMenuItem[] = [
  { to: '/dashboard', label: 'Дашборд цикла', icon: 'pi pi-chart-bar', perm: 'ROLE_R_DASHBOARD' },
  { to: '/staff', label: 'Сотрудники', icon: 'pi pi-users', perm: 'ROLE_R_STAFF' },
  { to: '/my-review', label: 'Моё ревью', icon: 'pi pi-pencil' },
  { to: '/assessments', label: 'Оценки', icon: 'pi pi-star', counter: 'assignmentsOpen' },
  // анкеты — отдельный раздел (приёмка 23.12): руководителям с подчинёнными
  // (данных-права нет — признак has_subordinates), администраторам — по праву
  { to: '/questionnaires', label: 'Анкеты ассесментов', icon: 'pi pi-clipboard',
    managerOnly: true, perm: 'ROLE_U_COMPETENCY_REASSESSMENT' },
  { to: '/calibration', label: 'Калибровки', icon: 'pi pi-sliders-h', perm: 'ROLE_V_REVIEW_RESULT' },
  { to: '/decisions', label: 'Решения и бюджет', icon: 'pi pi-wallet', perm: 'ROLE_R_DECISION_ANY' },
  { to: '/nominations', label: 'Номинации', icon: 'pi pi-arrow-circle-up', perm: 'ROLE_R_NOMINATION' },
  { to: '/imports', label: 'Импорт', icon: 'pi pi-download', perm: 'ROLE_C_IMPORT' },
  // значок нерешённых вопросов реестра (change competency-assessor-reconfirmation,
  // design реш. 5): число живых версий, где некому оценивать; с ним вход в админку
  // ведёт прямо к проблемным матрицам
  { to: '/admin', label: 'Админ', icon: 'pi pi-cog', perm: ADMIN_ENTRY_PERMS,
    counter: 'registryAttention' },
]

/** пункты, доступные по правам (`can` — проверка одного права); managerOnly пункт
 *  виден ещё и тем, у кого есть подчинённые (анкеты — обзор руководителя) */
export function visibleMenu(can: (perm: string) => boolean,
                            hasSubordinates = false): MainMenuItem[] {
  return MAIN_MENU.filter((i) => {
    const byPerm = !i.perm || (Array.isArray(i.perm) ? i.perm.some((p) => can(p)) : can(i.perm))
    if (byPerm) return true
    return i.managerOnly === true && hasSubordinates
  })
}

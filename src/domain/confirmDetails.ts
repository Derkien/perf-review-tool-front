/** Списки объектов действия в модалках подтверждения (change
 *  competency-assessor-reconfirmation, design реш. 6): блок «детали» диалога
 *  показывает до пяти записей, остальное — ссылкой «Посмотреть все (N)» на
 *  отфильтрованную страницу. Ссылка строится адресом (не состоянием в хранилище):
 *  переживает обновление, открывается в новой вкладке, одинакова для всех модалок. */
import type { ConfirmDetails } from '../composables/useAppConfirm'

/** «Сотрудники» ровно по этим сотрудникам (?ids=…): полный список за ссылкой */
export function staffIdsLink(ids: number[]): string {
  return `/staff?ids=${[...new Set(ids.filter((i) => i > 0))].join(',')}`
}

/** сотрудники модалкой: карточка каждого — переходом, полный список — ссылкой */
export function staffDetails(label: string,
  people: { id: number; name: string | null | undefined }[]): ConfirmDetails {
  const unique = [...new Map(people.map((p) => [p.id, p])).values()]
  return {
    label, allTo: staffIdsLink(unique.map((p) => p.id)),
    items: unique.map((p) => ({ label: p.name || `Сотрудник #${p.id}`, to: `/staff/${p.id}` })),
  }
}

type SessionRef = { session_id: number; employee_id: number; employee_name: string | null }

/** сессии модалкой: блок сессии в карточке сотрудника — переходом; suffix —
 *  пояснение записи (тип стороны, причина). related=false — имена без переходов
 *  (модалка, из которой не уводят со страницы) */
export function sessionDetails<T extends SessionRef>(label: string, refs: T[],
  suffix?: (r: T) => string, related = true): ConfirmDetails {
  return {
    label, allTo: related ? staffIdsLink(refs.map((r) => r.employee_id)) : undefined,
    items: refs.map((r) => ({
      label: `${r.employee_name || `Сотрудник #${r.employee_id}`}${suffix ? ` — ${suffix(r)}` : ''}`,
      to: related ? `/staff/${r.employee_id}?session=${r.session_id}` : undefined,
    })),
  }
}

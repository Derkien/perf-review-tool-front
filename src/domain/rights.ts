import { MAIN_MENU } from '../layouts/mainMenu'
import { MENU_GROUPS } from '../layouts/adminMenu'

/** «Где действует право» (change access-rights-matrix, design реш. 3): производная
 *  меню — раздел попадает в перечень, если код входит в его `perm` (одно право или
 *  любое из списка). Чистая функция от MAIN_MENU и MENU_GROUPS: новый раздел за
 *  правом появляется в перечне без правки матрицы. Пункт «Админ» — агрегат входа:
 *  перечисляются сами разделы админки, а не вход в неё. */
export type RightSection = { to: string; label: string }

/** код входит в perm пункта (perm может быть строкой, списком или отсутствовать) */
function permHas(perm: string | string[] | undefined, code: string): boolean {
  if (!perm) return false
  return Array.isArray(perm) ? perm.includes(code) : perm === code
}

/** разделы системы, которые открывает право: общие — по to, админские — «Админ → …» */
export function rightSections(code: string, menu = MAIN_MENU, groups = MENU_GROUPS): RightSection[] {
  const out: RightSection[] = []
  for (const item of menu) {
    if (item.to === '/admin') continue
    if (permHas(item.perm, code)) out.push({ to: item.to, label: item.label })
  }
  for (const group of groups) {
    for (const s of group.sections) {
      if (permHas(s.perm, code)) out.push({ to: `/admin/${s.key}`, label: `Админ → ${s.label}` })
    }
  }
  return out
}

/** разделы набора прав — без повторов (перечень «появятся / пропадут» в окнах воздействия) */
export function sectionsForCodes(codes: string[], menu = MAIN_MENU,
                                 groups = MENU_GROUPS): RightSection[] {
  const seen = new Set<string>()
  const out: RightSection[] = []
  for (const code of codes) {
    for (const section of rightSections(code, menu, groups)) {
      if (seen.has(section.to)) continue
      seen.add(section.to)
      out.push(section)
    }
  }
  return out
}

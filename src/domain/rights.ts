import { SYSTEM_MENU, type MainMenuGroup } from '../layouts/mainMenu'

/** «Где действует право» (change access-rights-matrix, design реш. 3): производная
 *  единого меню — пункт попадает в перечень, если код входит в его `perm` (одно право
 *  или любое из списка). Чистая функция от SYSTEM_MENU: новый раздел за правом
 *  появляется в перечне без правки матрицы. Путь называет группу меню — как до раздела
 *  дойти кликами по колонке («Данные и импорт → Импорт данных»). */
export type RightSection = { to: string; label: string }

/** код входит в perm пункта (perm может быть строкой, списком или отсутствовать) */
function permHas(perm: string | string[] | undefined, code: string): boolean {
  if (!perm) return false
  return Array.isArray(perm) ? perm.includes(code) : perm === code
}

/** разделы системы, которые открывает право: «<группа меню> → <пункт>» с адресом пункта */
export function rightSections(code: string, groups: MainMenuGroup[] = SYSTEM_MENU): RightSection[] {
  const out: RightSection[] = []
  for (const group of groups) {
    for (const item of group.items) {
      // агрегат входа («Схемы переходов» — любому, кто уже в админке) не перечисляется:
      // в перечне сами разделы, а не вход в зону
      if (item.entryOnly) continue
      if (permHas(item.perm, code)) {
        out.push({ to: item.to, label: `${group.title} → ${item.label}` })
      }
    }
  }
  return out
}

/** разделы набора прав — без повторов (перечень «появятся / пропадут» в окнах воздействия) */
export function sectionsForCodes(codes: string[], groups: MainMenuGroup[] = SYSTEM_MENU): RightSection[] {
  const seen = new Set<string>()
  const out: RightSection[] = []
  for (const code of codes) {
    for (const section of rightSections(code, groups)) {
      if (seen.has(section.to)) continue
      seen.add(section.to)
      out.push(section)
    }
  }
  return out
}

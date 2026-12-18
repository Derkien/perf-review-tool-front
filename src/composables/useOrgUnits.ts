import { onMounted, ref } from 'vue'
import { staffApi, type OrgUnit } from '../api/endpoints'

/** Узел дерева выбора: подпись — название и число сотрудников с вложенными; путь —
 *  в data (в сложной структуре названия повторяются). */
export type OrgUnitNode = {
  key: string
  label: string
  children: OrgUnitNode[]
  data: { path: string }
}

/** Дерево любой глубины из плоского списка (по parent_id); соседи — по пути. */
export function orgUnitTree(units: OrgUnit[]): OrgUnitNode[] {
  const byParent = new Map<number | null, OrgUnit[]>()
  for (const u of units) {
    const key = u.parent_id ?? null
    byParent.set(key, [...(byParent.get(key) || []), u])
  }
  const build = (parentId: number | null): OrgUnitNode[] =>
    (byParent.get(parentId) || [])
      .sort((a, b) => a.path.localeCompare(b.path, 'ru'))
      .map((u) => ({
        key: String(u.id), label: `${u.name} (${u.employees_total})`,
        children: build(u.id), data: { path: u.path },
      }))
  return build(null)
}

/** Узел вместе со всеми вложенными — что означает выбор подразделения в любом фильтре. */
export function orgSubtreeIds(units: OrgUnit[], rootId: number): Set<number> {
  const childrenOf = new Map<number, number[]>()
  for (const u of units) {
    if (u.parent_id != null) childrenOf.set(u.parent_id, [...(childrenOf.get(u.parent_id) || []), u.id])
  }
  const out = new Set<number>()
  const walk = (id: number) => {
    out.add(id)
    for (const c of childrenOf.get(id) || []) walk(c)
  }
  walk(rootId)
  return out
}

/** Названия узлов поддерева — для строк, где подразделение пришло только названием
 *  (хаб, анкеты, пользователи); null — фильтр не задан. */
export function orgSubtreeNames(units: OrgUnit[], rootId: number | null): Set<string> | null {
  if (rootId == null) return null
  const inside = orgSubtreeIds(units, rootId)
  return new Set(units.filter((u) => inside.has(u.id)).map((u) => u.name))
}

/** Подразделения читаются при монтировании — по запросу на потребителя; reload —
 *  после правки уровней или кадровой книги. */
export function useOrgUnits() {
  const units = ref<OrgUnit[]>([])
  const loading = ref(false)
  async function reload() {
    loading.value = true
    try {
      units.value = await staffApi.orgUnits()
    } catch {
      units.value = [] // без права на справочник фильтр остаётся пустым
    } finally {
      loading.value = false
    }
  }
  onMounted(reload)
  return { units, loading, reload }
}

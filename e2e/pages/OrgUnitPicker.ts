import { expect, type Locator, type Page } from '@playwright/test'

/** Панель открытого дерева: в DOM лежат и чужие панели (Select, DatePicker) с тем же
 *  атрибутом — отличаем по узлам дерева внутри. */
export const orgUnitPanel = (page: Page) =>
  page.locator('[data-pc-section="panel"]').filter({ has: page.locator('.p-tree-node-label') })
/** подписи видимых узлов — «название (число сотрудников с вложенными)» */
export const orgUnitLabels = (page: Page) => orgUnitPanel(page).locator('.p-tree-node-label')

/** Общий выбор подразделения — дерево (OrgUnitTreeSelect, change org-structure-configurable).
 *  Узел — по названию: совпадение с начала подписи — иначе «IT» ловил бы «IT-архив».
 *  Выбранный узел означает узел вместе со всеми вложенными (поддерево считает сервер).
 *  Панель закрывается сама. */
export async function pickOrgUnit(page: Page, field: Locator, name: string): Promise<void> {
  await field.click()
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  await orgUnitLabels(page).filter({ hasText: new RegExp(`^${escaped} \\(`) }).click()
  await expect(orgUnitPanel(page)).toBeHidden()
}

import { describe, expect, it } from 'vitest'
import { SYSTEM_MENU, visibleGroups } from '../src/layouts/mainMenu'
import { homeForAuth, trailFor } from '../src/layouts/breadcrumbs'
import { MENU_GROUPS, SECTION_LABELS } from '../src/layouts/adminMenu'

/**
 * Контракт единой навигации (change ui-rules-guard; Н6, заказчик 20.12: «я до любой
 * ссылки должен иметь возможность добраться из меню»): адреса крошек — адреса пунктов
 * меню, разделы админки — пункты меню, раскладка меню согласована с реестром разделов.
 * Живую сторону (подсветка, раскрытие группы) гонит e2e [G14]; здесь — дешёвый статический
 * слой, который ловит дрейф меню и троп раньше полного прогона.
 */

const canAll = () => true
const MENU_ADDRESSES = new Set(visibleGroups(canAll).flatMap((g) => g.items.map((i) => i.to)))
const HOME = homeForAuth(canAll)

describe('меню и крошки — одно дерево (Н6)', () => {
  it('все пункты SYSTEM_MENU уникальны по адресу', () => {
    const all = SYSTEM_MENU.flatMap((g) => g.items.map((i) => i.to))
    expect(new Set(all).size).toBe(all.length)
  })

  it('разделы вне админ-блока — пункты меню (крошки /errors, /notifications не «подвисают»)', () => {
    for (const path of ['/dashboard', '/staff', '/my-review', '/assessments', '/questionnaires',
                        '/calibration', '/decisions', '/nominations', '/imports',
                        '/notifications', '/errors']) {
      expect(MENU_ADDRESSES.has(path), path).toBe(true)
    }
  })

  it('каждый раздел админки — пункт меню', () => {
    for (const key of Object.keys(SECTION_LABELS)) {
      expect(MENU_ADDRESSES.has(`/admin/${key}`), key).toBe(true)
    }
  })

  it('раскладка меню согласована с реестром разделов: каждый админ-пункт — известный раздел с правом', () => {
    const registry = new Set(MENU_GROUPS.flatMap((g) => g.sections.map((s) => s.key)))
    for (const group of SYSTEM_MENU) {
      for (const item of group.items) {
        if (!item.section) continue
        expect(registry.has(item.section), item.section).toBe(true)
      }
    }
  })

  it('тропа любого известного адреса — только пункты меню (крошка-ссылка без адреса меню — нарушение Н6)', () => {
    const routes = ['/staff/17', '/calibration/5', '/imports', '/imports/staff', '/imports/staff/12',
                    '/admin/positions', '/admin/positions/12', '/admin/cycle-launch/new',
                    '/admin/schemas/7', '/admin/transitions-journal', '/errors', '/notifications']
    for (const path of routes) {
      const trail = trailFor(path, HOME, null)
      expect(trail.length, path).toBeGreaterThanOrEqual(2)
      // страницы разделов заканчиваются ссылкой на пункт меню, страницы сущностей —
      // подписью без ссылки (NN/g); проверяем каждую крошку со ссылкой
      for (const crumb of trail) {
        if (!crumb.to) continue
        expect(MENU_ADDRESSES.has(crumb.to),
               `${path}: крошка «${crumb.label}» → ${crumb.to}`).toBe(true)
      }
    }
  })

  it('меню по правам — подмножество полного: адреса от прав не зависят', () => {
    const limited = visibleGroups(() => false, true).flatMap((g) => g.items.map((i) => i.to))
    expect(limited.length).toBeGreaterThan(0)
    for (const to of limited) expect(MENU_ADDRESSES.has(to), to).toBe(true)
  })
})

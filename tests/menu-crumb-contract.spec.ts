import { describe, expect, it } from 'vitest'
import { ADMIN_ZONE, SYSTEM_MENU, visibleColumn, visibleGroups } from '../src/layouts/mainMenu'
import type { MainMenuGroup, MenuZone } from '../src/layouts/mainMenu'
import { homeForAuth, trailFor } from '../src/layouts/breadcrumbs'
import { MENU_GROUPS, SECTION_LABELS } from '../src/layouts/adminMenu'

/**
 * Контракт единой навигации (change ui-rules-guard; Н6, заказчик 20.12: «я до любой
 * ссылки должен иметь возможность добраться из меню») и новых правил зон меню
 * (Н7–Н9, заказчик 21.12: «Ты опять там нахерачивал какие-то админ двоеточие…
 * Справочники это единая как бы часть системы настраиваемая… Моё ревью это вообще
 * вот уже херота, которую нужно из меню как бы вытащить»). Живую сторону (подсветка,
 * раскрытие группы, зона в колонке) гонит e2e [G14] и admin-routing.spec.ts; здесь —
 * дешёвый статический слой, который ловит дрейф меню и троп раньше полного прогона.
 */

const canAll = () => true
const MENU_ADDRESSES = new Set(visibleGroups(canAll).flatMap((g) => g.items.map((i) => i.to)))
const HOME = homeForAuth(canAll)

describe('меню и крошки — одно дерево (Н6)', () => {
  it('все пункты SYSTEM_MENU уникальны по адресу', () => {
    const all = SYSTEM_MENU.flatMap((g) => g.items.map((i) => i.to))
    expect(new Set(all).size).toBe(all.length)
  })

  it('разделы вне админ-блока — пункты меню', () => {
    for (const path of ['/dashboard', '/staff', '/assessments', '/questionnaires',
                        '/self-reviews',
                        '/calibration', '/decisions', '/nominations', '/imports']) {
      expect(MENU_ADDRESSES.has(path), path).toBe(true)
    }
  })

  it('[приказ 22.12, order:9–11] «Уведомления» и «Журнал ошибок» — не пункты меню («вот эти два слева в меню не надо»): страницы — по колокольчику, счётчику ошибок и адресу', () => {
    expect(MENU_ADDRESSES.has('/notifications')).toBe(false)
    expect(MENU_ADDRESSES.has('/errors')).toBe(false)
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
    // /my-review в списке нет (Н9): страница живёт диплинками из заданий, её
    // крошка-раздел — текущая страница без ссылки, в меню пункта у неё нет
    const routes = ['/staff/17', '/calibration/5', '/imports', '/imports/staff', '/imports/staff/12',
                    '/admin/positions', '/admin/positions/12', '/admin/cycle-launch/new',
                    '/admin/schemas/7', '/admin/transitions-journal', '/errors', '/notifications',
                    '/self-reviews']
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

describe('зоны меню (Н7–Н9, заказчик 21.12)', () => {
  it('[Н7] ни одна подпись группы не начинается с «Админ:» («Ты опять там нахерачивал какие-то админ двоеточие»)', () => {
    const prefixed = SYSTEM_MENU.filter((g) => g.title.startsWith('Админ:'))
    expect(prefixed.map((g) => g.title)).toEqual([])
  })

  it('[Н7] подпись-зона «Администрирование» — после последней функциональной группы, перед «Справочниками», без адреса', () => {
    const column = visibleColumn(canAll)
    const zones = column.filter((e): e is MenuZone => 'zone' in e)
    expect(zones, 'зона в колонке одна').toHaveLength(1)
    const zone = zones[0]!
    expect(zone.title).toBe('Администрирование')
    expect(zone.key).toBe(ADMIN_ZONE.key)
    // у зоны нет адреса: она не пункт — «to» в модели отсутствует
    expect(Object.keys(zone)).not.toContain('to')
    // до зоны — функциональные группы плоского меню, после — админ-группы,
    // первая из них — «Справочники» (Н8)
    const zoneAt = column.indexOf(zone)
    const flat = visibleGroups(canAll)
    const before = column.slice(0, zoneAt).map((g) => (g as MainMenuGroup).title)
    const after = column.slice(zoneAt + 1).map((g) => (g as MainMenuGroup).title)
    expect(before).toEqual(flat.slice(0, before.length).map((g) => g.title))
    expect(after).toEqual(flat.slice(before.length).map((g) => g.title))
    expect(after[0]).toBe('Справочники')
  })

  it('[Н7] у сотрудника без админ-прав зоны нет; «Уведомления» (журнал, виды, лог) — админ-группа за правом журнала рассылки', () => {
    // страницы /errors и /notifications из меню убраны (приказ 22.12, order:9–11):
    // ни одной роли они в меню не видны; уведомления — админ-зона (order:9:
    // «Журнал уведомлений административная история, виды уведомлений тоже, лог рассылки тоже»)
    const employee = visibleColumn((p) => p === 'ROLE_R_DASHBOARD')
    expect(employee.some((e) => 'zone' in e), 'зоны без админ-групп нет').toBe(false)
    const employeeItems = employee
      .flatMap((e) => ('zone' in e ? [] : e.items.map((i) => i.to)))
    expect(employeeItems, '/errors в меню нет').not.toContain('/errors')
    expect(employeeItems, '/notifications в меню нет').not.toContain('/notifications')
    const admin = visibleColumn(canAll)
    const journals = admin.find((e) => (e as MainMenuGroup).title === 'Журналы и аудит') as MainMenuGroup
    expect(journals.items.map((i) => i.to))
      .toEqual(['/admin/activity', '/admin/audit', '/admin/transitions-journal'])
    const notifications = admin.find((e) => (e as MainMenuGroup).title === 'Уведомления') as MainMenuGroup
    expect(notifications.items.map((i) => i.to))
      .toEqual(['/admin/notifications', '/admin/notification-kinds', '/admin/outbox'])
  })

  it('[Н8] «Справочники» — одна группа зоны администрирования («Справочника они относятся не только к компетенции»)', () => {
    const holders = SYSTEM_MENU.filter((g) =>
      g.items.some((i) => ['/admin/dictionaries', '/admin/positions', '/admin/amt'].includes(i.to)))
    expect(holders.map((g) => g.title)).toEqual(['Справочники'])
    expect(holders[0]!.items.map((i) => i.to))
      .toEqual(['/admin/dictionaries', '/admin/positions', '/admin/amt'])
  })

  it('[Н9] «Моё ревью» — не пункт меню; «Оценки» на месте («нужно моё ревью убрать из админки… вход — задание»)', () => {
    expect(MENU_ADDRESSES.has('/my-review')).toBe(false)
    expect(MENU_ADDRESSES.has('/assessments')).toBe(true)
  })

  it('[Н9] homeForAuth без права на дашборд — хаб заданий «Оценки», не «Моё ревью»', () => {
    expect(homeForAuth(() => false)).toBe('/assessments')
    expect(homeForAuth((p) => p === 'ROLE_R_DASHBOARD')).toBe('/dashboard')
  })

  it('[SR] «Анкеты цикла» — пункт группы «Цикл ревью» (change self-review-acceptance): держателю права и руководителю с подчинёнными, рядовому сотруднику скрыт', () => {
    const item = SYSTEM_MENU.find((g) => g.key === 'cycle')!.items.find((i) => i.to === '/self-reviews')
    expect(item, 'пункт в функциональной группе «Цикл ревью»').toBeTruthy()
    expect(item!.label).toBe('Анкеты цикла')
    const flatWith = (can: (p: string) => boolean, hasSubordinates: boolean) =>
      visibleGroups(can, hasSubordinates).flatMap((g) => g.items.map((i) => i.to))
    // держатель права — виден
    expect(flatWith((p) => p === 'ROLE_R_SELF_REVIEWS', false)).toContain('/self-reviews')
    // руководитель с подчинёнными без права — виден (срез анкет делает сервер)
    expect(flatWith(() => false, true)).toContain('/self-reviews')
    // без права и без подчинённых — скрыт (право раньше списка)
    expect(flatWith(() => false, false)).not.toContain('/self-reviews')
  })
})

describe('zone-проверка меню после правок (приказ 22.12, бриф-п.5)', () => {
  const ADMIN_PERMS = ['ROLE_R_DASHBOARD', 'ROLE_R_STAFF', 'ROLE_C_IMPORT', 'ROLE_R_USERS',
    'ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT',
    'ROLE_U_ASSIGNMENTS', 'ROLE_R_ACTIVITY', 'ROLE_R_AUDIT', 'ROLE_R_DELIVERY_LOG',
    'ROLE_C_CYCLE', 'ROLE_V_REVIEW_RESULT', 'ROLE_R_DECISION_ANY', 'ROLE_R_NOMINATION']
  const ROLE_SETS: { role: string; perms: string[]; hasSubordinates: boolean }[] = [
    { role: 'сотрудник', perms: ['ROLE_V_EMPLOYEE_SUBORDINATE'], hasSubordinates: false },
    { role: 'руководитель с подчинёнными', perms: ['ROLE_R_DASHBOARD', 'ROLE_R_STAFF'],
      hasSubordinates: true },
    { role: 'СТО', perms: ADMIN_PERMS, hasSubordinates: true },
    { role: 'только журнал рассылки', perms: ['ROLE_R_DELIVERY_LOG'], hasSubordinates: false },
  ]
  it('ни одна роль не видит пустого блока меню: у каждой группы колонки есть пункты, зоны без групп нет', () => {
    for (const { role, perms, hasSubordinates } of ROLE_SETS) {
      const column = visibleColumn((p) => perms.includes(p), hasSubordinates)
      expect(column.length, `${role}: колонка не пуста`).toBeGreaterThan(0)
      for (const entry of column) {
        if ('zone' in entry) continue
        expect(entry.items.length, `${role}: группа «${entry.title}»`).toBeGreaterThan(0)
      }
    }
  })
  it('у админа все три административные вкладки уведомлений на месте (журнал, виды, лог рассылок)', () => {
    const items = visibleGroups((p) => ADMIN_PERMS.includes(p)).flatMap((g) => g.items.map((i) => i.to))
    for (const to of ['/admin/notifications', '/admin/notification-kinds', '/admin/outbox']) {
      expect(items, to).toContain(to)
    }
  })
})

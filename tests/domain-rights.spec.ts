import { describe, expect, it } from 'vitest'
import { rightSections, sectionsForCodes } from '../src/domain/rights'

// «Где действует» — производная меню (change access-rights-matrix, design реш. 3):
// раздел попадает в перечень, если код входит в его perm. Тесты — по реальному
// меню (MAIN_MENU / MENU_GROUPS): расхождение перечня с меню ловится здесь.

describe('domain/rights: перечень «Где действует» по меню', () => {
  it('право общего раздела — ссылка item.to с названием пункта меню', () => {
    // «Сотрудники» — общий раздел за ROLE_R_STAFF
    expect(rightSections('ROLE_R_STAFF')).toEqual([{ to: '/staff', label: 'Сотрудники' }])
    expect(rightSections('ROLE_R_DASHBOARD')).toEqual([{ to: '/dashboard', label: 'Дашборд цикла' }])
  })

  it('право админского раздела — «Админ → <label>» с адресом /admin/<key>', () => {
    // «Права доступа», «Оргструктура», «Настройки цикла», «Правила повышений» — одно право
    expect(rightSections('ROLE_U_SETTINGS')).toEqual([
      { to: '/admin/rights', label: 'Админ → Права доступа' },
      { to: '/admin/org-structure', label: 'Админ → Оргструктура' },
      { to: '/admin/settings', label: 'Админ → Настройки цикла' },
      { to: '/admin/rules', label: 'Админ → Правила повышений' },
    ])
  })

  it('perm-массив: право входит в перечень раздела за «любое из списка»', () => {
    // «Активность и аудит» — любой из ROLE_R_ACTIVITY / ROLE_R_AUDIT
    const where = rightSections('ROLE_R_ACTIVITY')
    expect(where).toContainEqual({ to: '/admin/activity', label: 'Админ → Активность и аудит' })
    // ROLE_R_AUDIT — ещё журнал переходов и входящие изменения
    expect(rightSections('ROLE_R_AUDIT')).toEqual(expect.arrayContaining([
      { to: '/admin/transitions-journal', label: 'Админ → Журнал переходов' },
      { to: '/admin/activity', label: 'Админ → Активность и аудит' },
      { to: '/admin/incoming', label: 'Админ → Входящие изменения' },
    ]))
  })

  it('право без раздела — пустой перечень (в матрице — «своего раздела нет»)', () => {
    // зарплаты и вилки оценки — действуют внутри экранов, в меню пунктов нет
    expect(rightSections('ROLE_V_SALARY_ANY')).toEqual([])
    expect(rightSections('ROLE_V_SALARY_SUBORDINATE')).toEqual([])
  })

  it('вход «Админ» (агрегат) не попадает в перечень', () => {
    // пункт /admin с ADMIN_ENTRY_PERMS не перечисляется — только сами разделы
    const where = rightSections('ROLE_U_SETTINGS')
    expect(where.every((s) => s.to !== '/admin')).toBe(true)
  })

  it('sectionsForCodes: объединение перечней без повторов (окна воздействия)', () => {
    const out = sectionsForCodes(['ROLE_R_STAFF', 'ROLE_U_SETTINGS', 'ROLE_R_STAFF'])
    // сотрудники + четыре админских; дубликат кода и повтор раздела не размножают записи
    expect(out.map((s) => s.to)).toEqual(['/staff', '/admin/rights', '/admin/org-structure',
                                         '/admin/settings', '/admin/rules'])
  })
})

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
    // «Права доступа», «Схема оргструктуры», «Подразделения», «Настройки цикла», «Правила
    // повышений», «Решения по событиям» — одно право; порядок — по группам меню
    expect(rightSections('ROLE_U_SETTINGS')).toEqual([
      { to: '/admin/rights', label: 'Админ → Права доступа' },
      { to: '/admin/org-scheme', label: 'Админ → Схема оргструктуры' },
      { to: '/admin/org-structure', label: 'Админ → Подразделения' },
      { to: '/admin/settings', label: 'Админ → Настройки цикла' },
      { to: '/admin/rules', label: 'Админ → Правила повышений' },
      { to: '/admin/hr-decisions', label: 'Админ → Решения по событиям' },
    ])
  })

  it('журналы — каждый за своим правом, отдельным разделом', () => {
    // бывшие «Активность и аудит» — два журнала за двумя правами (заказчик 20.12)
    expect(rightSections('ROLE_R_ACTIVITY')).toEqual([
      { to: '/admin/activity', label: 'Админ → Действия пользователей' }])
    // ROLE_R_AUDIT — аудит изменений, журнал переходов, пакеты импорта
    expect(rightSections('ROLE_R_AUDIT')).toEqual(expect.arrayContaining([
      { to: '/admin/transitions-journal', label: 'Админ → Журнал переходов' },
      { to: '/admin/audit', label: 'Админ → Аудит изменений' },
      { to: '/admin/incoming', label: 'Админ → Пакеты импорта' },
    ]))
    expect(rightSections('ROLE_R_AUDIT').some((s) => s.to === '/admin/activity')).toBe(false)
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
    // сотрудники + шесть админских; дубликат кода и повтор раздела не размножают записи
    expect(out.map((s) => s.to)).toEqual(['/staff', '/admin/rights', '/admin/org-scheme',
                                         '/admin/org-structure', '/admin/settings', '/admin/rules',
                                         '/admin/hr-decisions'])
  })
})

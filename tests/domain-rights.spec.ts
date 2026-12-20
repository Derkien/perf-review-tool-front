import { describe, expect, it } from 'vitest'
import { rightSections, sectionsForCodes } from '../src/domain/rights'

// «Где действует» — производная единого меню (change access-rights-matrix, design
// реш. 3): пункт попадает в перечень, если код входит в его perm. Тесты — по реальному
// меню (SYSTEM_MENU): расхождение перечня с меню ловится здесь. Путь называет группу
// меню — как до раздела дойти кликами по колонке (change ui-rules-guard, Н6).

describe('domain/rights: перечень «Где действует» по единому меню', () => {
  it('право общего раздела — «<группа> → <пункт>» с адресом пункта', () => {
    // «Сотрудники» — раздел группы «Организация» за ROLE_R_STAFF
    expect(rightSections('ROLE_R_STAFF'))
      .toEqual([{ to: '/staff', label: 'Организация → Сотрудники' }])
    expect(rightSections('ROLE_R_DASHBOARD'))
      .toEqual([{ to: '/dashboard', label: 'Обзор → Дашборд цикла' }])
  })

  it('право настроек — разделы пяти групп меню, порядок — по группам', () => {
    // «Права доступа», «Схема оргструктуры», «Подразделения», «Настройки цикла»,
    // «Правила повышений», «Решения по событиям» — одно право
    expect(rightSections('ROLE_U_SETTINGS')).toEqual([
      { to: '/admin/hr-decisions', label: 'Данные и импорт → Решения по событиям' },
      { to: '/admin/settings', label: 'Админ: цикл → Настройки цикла' },
      { to: '/admin/rules', label: 'Админ: цикл → Правила повышений' },
      { to: '/admin/org-scheme', label: 'Админ: организация → Схема оргструктуры' },
      { to: '/admin/org-structure', label: 'Админ: организация → Подразделения' },
      { to: '/admin/rights', label: 'Админ: доступ → Права доступа' },
    ])
  })

  it('журналы — каждый за своим правом, отдельным пунктом группы «Журналы и аудит»', () => {
    // бывшие «Активность и аудит» — два журнала за двумя правами (заказчик 20.12)
    expect(rightSections('ROLE_R_ACTIVITY')).toEqual([
      { to: '/admin/activity', label: 'Журналы и аудит → Действия пользователей' }])
    // ROLE_R_AUDIT — аудит изменений, журнал переходов и чтение реестра импорта
    expect(rightSections('ROLE_R_AUDIT')).toEqual(expect.arrayContaining([
      { to: '/admin/transitions-journal', label: 'Журналы и аудит → Журнал переходов' },
      { to: '/admin/audit', label: 'Журналы и аудит → Аудит изменений' },
      { to: '/imports', label: 'Данные и импорт → Импорт данных' },
    ]))
    expect(rightSections('ROLE_R_AUDIT').some((s) => s.to === '/admin/activity')).toBe(false)
  })

  it('право без раздела — пустой перечень (в матрице — «своего раздела нет»)', () => {
    // зарплаты и вилки оценки — действуют внутри экранов, в меню пунктов нет
    expect(rightSections('ROLE_V_SALARY_ANY')).toEqual([])
    expect(rightSections('ROLE_V_SALARY_SUBORDINATE')).toEqual([])
  })

  it('пункты без права и «Схемы переходов» (любое право админки) — не по конкретному коду', () => {
    // у пункта «Моё ревью», «Оценки», «Уведомления», «Журнал ошибок» права нет —
    // за код они не отвечают; «Схемы переходов» — список входа, не один код
    const where = rightSections('ROLE_U_SETTINGS')
    for (const to of ['/my-review', '/assessments', '/notifications', '/errors',
                      '/admin/state-machines']) {
      expect(where.some((s) => s.to === to), to).toBe(false)
    }
  })

  it('sectionsForCodes: объединение перечней без повторов (окна воздействия)', () => {
    const out = sectionsForCodes(['ROLE_R_STAFF', 'ROLE_U_SETTINGS', 'ROLE_R_STAFF'])
    // сотрудники + шесть разделов настроек; дубликат кода и повтор раздела не размножают записи
    expect(out.map((s) => s.to)).toEqual(['/staff', '/admin/hr-decisions', '/admin/settings',
                                          '/admin/rules', '/admin/org-scheme', '/admin/org-structure',
                                          '/admin/rights'])
  })
})

/**
 * Маршруты-разделы: каждый несёт одну информацию. Один список для гон правил интерфейса
 * (ui-rules.spec.ts) и гварда «содержимое блока — в границах блока» (block-bounds.spec.ts).
 */
export const SECTION_ROUTES = [
  '/dashboard', '/staff', '/questionnaires', '/notifications', '/errors',
  '/self-reviews',
  '/calibration', '/decisions', '/nominations', '/imports', '/assessments', '/my-review',
  '/imports/staff', '/imports/traffic', '/admin/positions', '/admin/amt',
  '/admin/users', '/admin/rights', '/admin/org-scheme', '/admin/org-structure',
  '/admin/settings', '/admin/rules', '/admin/schemas', '/admin/types', '/admin/dictionaries',
  '/admin/schemas-coverage', '/admin/assessors', '/admin/reassessment',
  '/admin/assessment-sessions', '/admin/assignments', '/admin/transitions-journal',
  '/admin/state-machines', '/admin/activity', '/admin/audit',
  '/admin/hr-decisions', '/admin/notifications', '/admin/notification-kinds', '/admin/outbox',
  '/admin/cycle-launch', '/admin/roles', '/admin/sessions',
  // страница профиля прав и база знаний: вход из шапки / пункт «Помощь» (22.12)
  '/my-rights', '/faq',
]

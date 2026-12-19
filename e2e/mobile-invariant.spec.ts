import { expect, test } from '@playwright/test'
import { activeSoftMatrix, adminAuth, employeeId, login, sessions, USERS } from './helpers'

/**
 * Инвариант мобильной геометрии (openspec: adaptive-layout): на ширине телефона
 * ни один маршрут под админом и рядовым сотрудником не даёт горизонтальной
 * прокрутки страницы. Список маршрутов — константой ниже; новый раздел — строка здесь.
 */
test.use({ viewport: { width: 390, height: 844 } })

const COMMON_ROUTES = [
  '/dashboard', '/staff', '/my-review', '/assessments', '/calibration',
  '/decisions', '/nominations', '/imports', '/notifications', '/errors',
]

const ADMIN_SECTIONS = [
  '/admin/users', '/admin/rights', '/admin/org-structure', '/admin/settings',
  '/admin/rules', '/admin/schemas', '/admin/types', '/admin/dictionaries',
  '/admin/schemas-coverage', '/admin/assessors', '/admin/reassessment',
  '/admin/assessment-sessions', '/admin/assignments', '/admin/transitions-journal',
  '/admin/state-machines', '/admin/state-machines/review_cycle',
  '/admin/activity', '/admin/incoming', '/admin/notifications', '/admin/outbox',
]

/** замер переполнения страницы: documentElement.scrollWidth - innerWidth */
async function overflowOf(page: import('@playwright/test').Page): Promise<number> {
  await page.waitForLoadState('networkidle')
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

test.describe('инвариант: страница без горизонтальной прокрутки на 390x844', () => {
  test('админ: общие маршруты, разделы админки и карточки', async ({ page, request }) => {
    await login(page, USERS.admin)
    // id карточек — из сида e2e-мира (правило scripts/e2e.sh: id не хардкодятся)
    const auth = await adminAuth(request)
    const empId = await employeeId(request, USERS.employee.email)
    const matrixId = await activeSoftMatrix(request, auth)
    const launches = await request.get('/api/v1/admin/competency-reassessment/launches?page=1&page_size=1',
      { headers: auth })
    const launchId = ((await launches.json()) as { items: { id: number }[] }).items[0]?.id
    const empSessions = await sessions(request, auth, empId)
    const sessionId = empSessions[0]?.id

    const routes = [...COMMON_ROUTES, ...ADMIN_SECTIONS,
      `/staff/${empId}`, '/staff/' + `${empId}/comp`,
      `/admin/schemas/${matrixId}`,
      launchId ? `/admin/reassessment/${launchId}` : null,
      sessionId ? `/staff/${empId}?session=${sessionId}` : null,
    ].filter((r): r is string => r !== null)

    for (const route of routes) {
      await page.goto(`/#${route}`)
      await page.waitForURL((u) => u.hash === `#${route.split('?')[0]}` || u.hash.startsWith(`#${route}`))
      const over = await overflowOf(page)
      expect(over, route).toBeLessThanOrEqual(0)
    }

    // кадры ключевых экранов — смотрит глазами сдающий
    const shots: [string, string][] = [
      ['/dashboard', '01-dashboard'],
      ['/staff', '02-staff'],
      [`/staff/${empId}`, '03-employee-card'],
      ['/assessments', '04-assessments'],
      ['/admin/transitions-journal', '05-transitions-journal'],
      [`/admin/schemas/${matrixId}`, '06-matrix-card'],
    ]
    for (const [route, name] of shots) {
      await page.goto(`/#${route}`)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(400)
      await page.screenshot({ path: `e2e/screenshots/mobile/${name}.png` })
    }
  })

  test('сотрудник: общие маршруты и своя карточка', async ({ page, request }) => {
    await login(page, USERS.employee)
    const empId = await employeeId(request, USERS.employee.email)
    for (const route of [...COMMON_ROUTES, `/staff/${empId}`]) {
      await page.goto(`/#${route}`)
      await page.waitForURL((u) => u.hash === `#${route.split('?')[0]}` || u.hash.startsWith(`#${route}`))
      const over = await overflowOf(page)
      expect(over, route).toBeLessThanOrEqual(0)
    }
  })
})

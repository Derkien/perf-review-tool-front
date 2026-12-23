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
  '/admin/users', '/admin/rights', '/admin/org-scheme', '/admin/org-structure', '/admin/settings',
  '/admin/rules', '/admin/schemas', '/admin/types', '/admin/dictionaries',
  '/admin/schemas-coverage', '/admin/assessors', '/admin/reassessment',
  '/admin/assessment-sessions', '/admin/assignments', '/admin/transitions-journal',
  '/admin/state-machines', '/admin/state-machines/review_cycle',
  '/admin/activity', '/admin/audit', '/admin/hr-decisions',
  '/admin/notifications', '/admin/notification-kinds', '/admin/outbox',
  '/admin/positions', '/admin/amt', '/admin/cycle-launch',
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
    // длинное имя цикла: подпись селекта на дашборде усекается, а не растягивает страницу
    // (регресс 20.12 — «Цикл e2e <мс> · до 2027-06-30 · подготовка» дал 115 px прокрутки);
    // цикл свой и по завершении отменяется — иначе остался бы действующим циклом мира
    const created = await request.post('/api/v1/reviews/cycles', { headers: auth, data: {
      name: `Цикл с очень длинным названием для проверки узкого экрана e2e ${Date.now()}`,
      stage: 'preparation', period_start: '2027-01-01', period_end: '2027-06-30' } })
    expect(created.status(), 'цикл с длинным именем').toBeLessThan(300)
    const longCycleId = (await created.json() as { id: number }).id
    const empId = await employeeId(request, USERS.employee.email)
    const matrixId = await activeSoftMatrix(request, auth)
    const launches = await request.get('/api/v1/admin/competency-reassessment/launches',
      { headers: auth })
    const launchId = ((await launches.json()) as { items: { id: number }[] }).items[0]?.id
    const empSessions = await sessions(request, auth, empId)
    const sessionId = empSessions[0]?.id

    const routes = [...COMMON_ROUTES, ...ADMIN_SECTIONS,
      `/staff/${empId}`, `/staff/${empId}/comp`,
      `/admin/schemas/${matrixId}`,
      launchId ? `/admin/reassessment/${launchId}` : null,
      sessionId ? `/staff/${empId}?session=${sessionId}` : null,
    ].filter((r): r is string => r !== null)

    // кадры ключевых экранов — смотрит глазами сдающий
    const shots: [string, string][] = [
      ['/dashboard', '01-dashboard'],
      ['/staff', '02-staff'],
      [`/staff/${empId}`, '03-employee-card'],
      ['/assessments', '04-assessments'],
      ['/admin/transitions-journal', '05-transitions-journal'],
      [`/admin/schemas/${matrixId}`, '06-matrix-card'],
      ['/admin/org-scheme', '07-org-scheme'],
      ['/notifications', '08-notifications'],
    ]
    try {
      await expectNoOverflow(page, routes)
    } finally {
      // отмена — с причиной (order:79/Ф6: сервер без причины отказывает 422)
      const cancelled = await request.post(`/api/v1/reviews/cycles/${longCycleId}/cancel`,
        { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
      expect(cancelled.status(), 'отмена цикла с длинным именем').toBeLessThan(300)
    }

    for (const [route, name] of shots) {
      await openRoute(page, route)
      await page.screenshot({ path: `e2e/screenshots/mobile/${name}.png` })
    }
  })

  test('сотрудник: общие маршруты и своя карточка', async ({ page, request }) => {
    await login(page, USERS.employee)
    const empId = await employeeId(request, USERS.employee.email)
    // маршруты без права роутер подменяет первым доступным — замеряется то, что открыто
    await expectNoOverflow(page, [...COMMON_ROUTES, `/staff/${empId}`])
  })
})

// «Таблица внутри вёрстки на любом экране» (ui-rules-guard): правило проверяется
// гонами и на 1024 — широкие журналы (пакеты импорта, сбои доставки) там уже шире
// панели и обязаны прокручиваться внутри своего блока, не распирая страницу
test.describe('инвариант: страница без горизонтальной прокрутки на 1024x768', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('админ: те же маршруты — таблицы шире панели прокручиваются внутри блока', async ({ page, request }) => {
    await login(page, USERS.admin)
    const auth = await adminAuth(request)
    const empId = await employeeId(request, USERS.employee.email)
    const matrixId = await activeSoftMatrix(request, auth)
    const launches = await request.get('/api/v1/admin/competency-reassessment/launches',
      { headers: auth })
    const launchId = ((await launches.json()) as { items: { id: number }[] }).items[0]?.id
    const empSessions = await sessions(request, auth, empId)
    const sessionId = empSessions[0]?.id

    const routes = [...COMMON_ROUTES, ...ADMIN_SECTIONS,
      `/staff/${empId}`, `/staff/${empId}/comp`,
      `/admin/schemas/${matrixId}`,
      launchId ? `/admin/reassessment/${launchId}` : null,
      sessionId ? `/staff/${empId}?session=${sessionId}` : null,
    ].filter((r): r is string => r !== null)
    await expectNoOverflow(page, routes)
  })
})

/** открыть маршрут и дать ему загрузиться: смена hash не перезагружает документ,
 *  поэтому сперва даём роутеру смонтировать экран и запустить его запросы */
async function openRoute(page: import('@playwright/test').Page, route: string) {
  await page.goto(`/#${route}`)
  await page.waitForTimeout(700)
  await page.waitForLoadState('networkidle')
}

async function expectNoOverflow(page: import('@playwright/test').Page, routes: string[]) {
  for (const route of routes) {
    await openRoute(page, route)
    const over = await overflowOf(page)
    expect(over, route).toBeLessThanOrEqual(0)
  }
}

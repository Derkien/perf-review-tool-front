import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { adminAuth, employeeId, login, sessions, USERS } from './helpers'

/**
 * Подсказка на телефоне (openspec: adaptive-layout; заказчик 23.12: «на мобильных интерфейсах
 * это не занимало все окно»): тап показывает её, тап мимо гасит; на 390 px она в окне с полями
 * и не шире 86 % экрана, стрелка — на цель, строки — те же, что на десктопе (К18). Мышь в узком
 * окне — та же подгонка.
 */
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const MARGIN = 8
const LINES = ['Итог соответствия — зачёт нормы грейда по пунктам', '', 'Сколько пунктов зачтено из всех, по каждой стороне', '',
  'Тот же расчёт, что в матрице соответствий сессии', 'У сессии без отметок итога нет']

async function openSessionCard(page: Page, request: APIRequestContext): Promise<void> {
  await login(page, USERS.admin)
  // id — из сида e2e-мира (правило scripts/e2e.sh: id не хардкодятся)
  const auth = await adminAuth(request)
  const empId = await employeeId(request, USERS.employee.email)
  const sessionId = (await sessions(request, auth, empId))[0]?.id
  expect(sessionId, 'у сотрудника сида есть сессия').toBeDefined()
  await page.goto(`/#/staff/${empId}?session=${sessionId}`)
  // страница досоздаёт блоки и ширины колонок таблиц уже после загрузки — ждём тишины сети
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600)
}

/** прокрутить к цели и дать прокрутке улечься (событие прокрутки гасит подсказку); цель — в окне */
async function bringIntoView(page: Page, target: Locator): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await target.scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    const box = await target.boundingBox()
    if (box && box.y >= 60 && box.y + box.height <= 780) return
  }
  throw new Error('цель не прокрутилась в окно')
}

/** граница подсказки относительно окна */
const boxOf = (tip: Locator) => tip.evaluate((el) => {
  const b = el.getBoundingClientRect()
  return { left: b.left, right: b.right, width: b.width, top: b.top, bottom: b.bottom,
    vw: window.innerWidth, vh: window.innerHeight }
})

async function expectWithinWindow(tip: Locator): Promise<void> {
  const box = await boxOf(tip)
  expect(box.left, 'левое поле').toBeGreaterThanOrEqual(MARGIN)
  expect(box.right, 'правое поле').toBeLessThanOrEqual(box.vw - MARGIN)
  expect(box.top, 'верхнее поле').toBeGreaterThanOrEqual(0)
  expect(box.bottom, 'нижнее поле').toBeLessThanOrEqual(box.vh)
  expect(box.width, 'не шире 86 % экрана').toBeLessThanOrEqual(box.vw * 0.86 + 1)
}

/** два кадра: подсказка следует за целью по кадрам — мерить после них */
const afterFrames = (page: Page) => page.evaluate(() => new Promise<void>((done) => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()))
}))

/** стрелка над целью: её центр — в горизонтальных границах значка (± 2 px) */
async function expectArrowOn(tip: Locator, icon: Locator): Promise<void> {
  const [arrow, box] = [await boxOf(tip.locator('[data-pc-section="arrow"]')), await boxOf(icon)]
  const mid = (arrow.left + arrow.right) / 2
  expect(mid).toBeGreaterThanOrEqual(box.left - 2)
  expect(mid).toBeLessThanOrEqual(box.right + 2)
}

test.describe('подсказка на телефоне — тап', () => {
  test.use(PHONE)

  test('тап показывает подсказку строками, в окне с полями, стрелка на значок; тап мимо гасит', async ({ page, request }) => {
    await openSessionCard(page, request)
    const info = page.getByTestId('session-result-info').first()
    await bringIntoView(page, info)
    await info.tap()
    const tip = page.locator('.p-tooltip').filter({ visible: true }).last()
    await expect(tip).toHaveCSS('opacity', '1')
    expect((await tip.innerText()).split('\n')).toEqual(LINES)
    await afterFrames(page)
    await expectWithinWindow(tip)
    await expectArrowOn(tip, info)
    await page.screenshot({ path: 'e2e/screenshots/tooltip-touch/01-tap.png' })

    await page.touchscreen.tap(350, 115) // пустое место в строке заголовка — вне метки
    await expect(tip).toHaveCount(0)
  })

  test('широкая подсказка значка у правого края — тоже в окне', async ({ page }) => {
    await login(page, USERS.admin)
    await page.goto('/#/admin/roles')
    const warn = page.locator('[data-testid^="role-intersections-"]').first()
    await bringIntoView(page, warn)
    await warn.tap()
    const tip = page.locator('.p-tooltip').filter({ visible: true }).last()
    await expect(tip).toHaveCSS('opacity', '1')
    await afterFrames(page)
    await expectWithinWindow(tip)
    await page.screenshot({ path: 'e2e/screenshots/tooltip-touch/02-edge.png' })
  })

  test('подсказка графика (радар компетенций): тап по точке — в окне с полями; тап мимо гасит', async ({ page, request }) => {
    // заказчик 23.12: «на мобильной версии при просмотре этого в карточке - окошки вот так всплывают
    // криво» — подсказка ECharts уходила за левый край экрана и тапом не закрывалась
    await login(page, USERS.admin)
    // id и значения — из мира e2e (правило scripts/e2e.sh: id не хардкодятся)
    const empId = await employeeId(request, USERS.employee.email)
    const radarLoaded = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/radar?'))
    await page.goto(`/#/staff/${empId}/comp`)
    const radar = await (await radarLoaded).json() as {
      axis: string[]; manager: (number | null)[]; self: (number | null)[]; norm: (number | null)[]
    }
    const canvas = page.locator('.comp-radar canvas').first()
    await expect(canvas).toBeVisible()
    // страница досоздаёт блоки над радаром уже после ответа /radar — между замером и тапом холст
    // уезжает вниз и тап летит мимо: ждать тишины сети и устойчивого положения холста
    await page.waitForLoadState('networkidle')
    await canvas.scrollIntoViewIfNeeded()
    let box = (await canvas.boundingBox())!
    for (let attempt = 0; attempt < 5; attempt++) {
      await page.waitForTimeout(400)
      const next = (await canvas.boundingBox())!
      const settled = next.y === box.y && next.x === box.x
      box = next
      if (settled) break
      await canvas.scrollIntoViewIfNeeded()
    }
    // первая точка любого ряда: разметка → норма грейда (её полигон есть и без разметок — тест не
    // зависит от сессий в мире); ось i идёт от центра против часовой, 0-я — вверх: (−sin, −cos)·i·2π/n
    const point = ([['Руководитель', radar.manager], ['Самооценка', radar.self], ['Норма грейда', radar.norm]] as const)
      .flatMap(([, values]) => values.map((value, axis) => ({ value, axis })))
      .find((p) => p.value != null)
    expect(point, 'на радаре сотрудника есть точка ряда').toBeTruthy()
    const rMax = Math.min(box.width, box.height) * 0.48 / 2
    const angle = point!.axis * 2 * Math.PI / radar.axis.length
    await page.touchscreen.tap(
      box.x + box.width / 2 - Math.sin(angle) * point!.value! / 10 * rMax,
      box.y + box.height / 2 - Math.cos(angle) * point!.value! / 10 * rMax)
    // подсказка ECharts — абсолют внутри холста (z-index 9999999)
    const tip = page.locator('.comp-radar > div > div[style*="9999999"]')
    await expect(tip).toBeVisible()
    // в точке могут сходиться два ряда (разметка = норма) — ECharts назовёт верхний; сверяем категорию оси
    expect(await tip.innerText()).toContain(radar.axis[point!.axis])
    await expectWithinWindow(tip)
    await page.screenshot({ path: 'e2e/screenshots/tooltip-touch/04-chart-tap.png' })

    await page.touchscreen.tap(8, box.y + box.height / 2) // поле страницы слева от графика
    await expect(tip).toBeHidden()
  })
})

test.describe('подсказка в узком окне — мышь', () => {
  test.use({ viewport: PHONE.viewport })

  test('наведение: та же подсказка в окне с полями, стрелка на значок; клик мимо гасит её как на десктопе', async ({ page, request }) => {
    await openSessionCard(page, request)
    const info = page.getByTestId('session-result-info').first()
    await bringIntoView(page, info)
    await info.hover()
    const tip = page.locator('.p-tooltip').filter({ visible: true }).last()
    await expect(tip).toHaveCSS('opacity', '1')
    expect((await tip.innerText()).split('\n')).toEqual(LINES)
    await afterFrames(page)
    await expectWithinWindow(tip)
    await expectArrowOn(tip, info)
    await page.screenshot({ path: 'e2e/screenshots/tooltip-touch/03-narrow-mouse.png' })
    await page.mouse.click(5, 300) // клик вне цели: mouseleave
    await expect(tip).toHaveCount(0)
  })
})

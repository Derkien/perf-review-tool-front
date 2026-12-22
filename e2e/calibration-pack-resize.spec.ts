import { expect, test, type Locator } from '@playwright/test'
import { adminAuth, login, USERS } from './helpers'
import { CalibrationSessionPage } from './pages/CalibrationSessionPage'

/**
 * Верстка пакета калибровки при ресайзе окна (change calibration-session-management).
 * Слова заказчика: «вот эти блоки, когда начал растягивать экран, они растянулись,
 * а назад не восстановились» (20.12). Причина: canvas ECharts получает инлайн
 * px-ширину и без contain: inline-size на корне RadarChart вкладывает её в
 * min-content трека 1fr карточки (.grid 380px 1fr) — рост запоминался, сжатие нет
 * (ResizeObserver молчит: контейнер не меняется). Сценарий только читает:
 * сидовая сессия «Калибровка Backend»; админ не участник — markViewed не уходит
 * (Ф2: без участия запроса нет), данных не меняет.
 */

test.use({ viewport: { width: 1280, height: 720 } })

/** Ширина элемента, устойчивая в двух соседних замерах (замер, не «глаза»). */
async function stableWidth(loc: Locator): Promise<number> {
  const read = () => loc.evaluate((el) => el.getBoundingClientRect().width)
  let prev = -1
  await expect.poll(async () => {
    const w = await read()
    const stable = prev >= 0 && Math.abs(w - prev) <= 1
    prev = w
    return stable
  }, { timeout: 15_000 }).toBe(true)
  return prev
}

test.describe('Пакет калибровки: ресайз окна (храповик ширин)', () => {
  test('растяжение окна делает пакет шире, обратное сжатие возвращает ширину — без горизонтальной прокрутки',
    async ({ page, request }) => {
      // джоба автооткрытия — раз в минуту: на свежем сиде ждём статус до ~95 с
      test.setTimeout(240_000)
      await login(page, USERS.admin)
      const auth = await adminAuth(request)
      const sessionPage = new CalibrationSessionPage(page)

      // --- сидовая сессия «Калибровка Backend» в статусе «Идёт» ---
      let sessionId = 0
      await expect(async () => {
        const resp = await request.get('/api/v1/calibration/sessions',
          { headers: auth, params: { page_size: 200 } })
        expect(resp.status(), 'список калибровок').toBeLessThan(300)
        const body = (await resp.json()) as
          { items: { kind: string; id: number; title: string; status: string }[] }
        const found = body.items.find((s) =>
          s.kind === 'session' && s.title === 'Калибровка Backend' && s.status === 'in_progress')
        expect(found, 'сидовая «Калибровка Backend» открыта джобой').toBeTruthy()
        sessionId = found!.id
      }).toPass({ timeout: 95_000 })

      // --- пункт с радаром (только чтение: GET pack) ---
      const detail = (await (await request.get(`/api/v1/calibration/sessions/${sessionId}`,
        { headers: auth })).json()) as { items: { item_id: number; employee_id: number }[] }
      expect(detail.items.length, 'в сессии есть пункты').toBeGreaterThan(0)
      type PackRadar = { competency_radar?: { axis?: string[] } }
      const radarAxes = async (employeeId: number): Promise<number> => {
        const resp = await request.get(
          `/api/v1/calibration/sessions/${sessionId}/pack/${employeeId}`, { headers: auth })
        if (resp.status() >= 300) return 0
        const pack = (await resp.json()) as PackRadar
        return pack.competency_radar?.axis?.length ?? 0
      }
      let item = detail.items[0]
      if (!(await radarAxes(item.employee_id))) {
        for (const it of detail.items) {
          if (await radarAxes(it.employee_id)) { item = it; break }
        }
      }
      expect(await radarAxes(item.employee_id),
        'в сидовой сессии есть пункт с разметками для радара').toBeGreaterThan(0)

      // --- карточка и пакет: canvas радара отрисован ---
      await sessionPage.open(sessionId)
      await sessionPage.openPack(item)
      const packCard = sessionPage.packCard(item.employee_id)
      await packCard.locator('canvas').waitFor()

      // --- 1280×720 → 1900×900 → 1280×720: растяжение видно, сжатие возвращает ---
      // храповик заводится, только когда холст радара РЕАЛЬНО занял новую ширину
      // (инлайн px от ECharts): ждём холст, а не трек — трек растёт мгновенно, и по
      // нему проверка сжимала окно раньше, чем радар запоминал ширину (гонка)
      const radar = packCard.locator('canvas').first()
      const px = (loc: Locator) => loc.evaluate((el) => el.getBoundingClientRect().width)
      const w0 = await stableWidth(packCard)
      const c0 = await px(radar)
      await page.setViewportSize({ width: 1900, height: 900 })
      await expect.poll(() => px(radar), { timeout: 15_000 }).toBeGreaterThan(c0 + 50)
      expect(await px(packCard), 'при растяжении пакет стал шире').toBeGreaterThan(w0 + 50)
      await page.setViewportSize({ width: 1280, height: 720 })
      await expect.poll(() => px(packCard), { timeout: 15_000 }).toBeLessThanOrEqual(w0 + 2)
      await expect.poll(() => px(radar), { timeout: 15_000 }).toBeLessThanOrEqual(c0 + 2)

      // --- графики не выходят за рамки блока (приказ 22.12: «график выползает за
      //     рамки… проверить графики»): svg спарклайнов эффективности/светофора —
      //     флюид, ширина 100% контейнера — инвариант в обоих крайних окнах ---
      const sparkInBounds = () => packCard.locator('.ins-card').evaluateAll((cards) =>
        cards.flatMap((card) =>
          Array.from(card.querySelectorAll('svg')).map((svg) => ({
            svg: svg.getBoundingClientRect().width,
            card: card.getBoundingClientRect().width - 24, // паддинги 12 px (К2)
          }))))
      const big = await sparkInBounds()
      expect(big.length, 'в пакете есть спарклайны (мир сида)').toBeGreaterThan(0)
      for (const m of big) expect(m.svg, 'спарклайн в границах блока при 1900px')
        .toBeLessThanOrEqual(m.card + 1)
      await page.setViewportSize({ width: 1280, height: 720 })
      await expect.poll(async () => {
        const m = await sparkInBounds()
        return m.every((x) => x.svg <= x.card + 1)
      }, { timeout: 10_000 }).toBe(true)

      await expect.poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        { timeout: 10_000 }).toBeLessThanOrEqual(0)
    })
})

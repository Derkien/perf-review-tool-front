import { expect, test, type Page } from '@playwright/test'
import { login, USERS } from './helpers'
import { SECTION_ROUTES } from './routes'

/**
 * Содержимое блока — в границах блока (правило К17 реестра UI-RULES.md; заказчик 23.12:
 * «фикси отображение» — на дашборде во встроенном браузере переключатель видов распределения
 * вылезал из карточки под соседнюю). Проверка на двух ширинах окна, между которыми обычные
 * прогоны не ходят (гон правил — при 1280): 970 px — область контента рядом с боковым меню,
 * двухстолбцовые раскладки уже встают в один столбец; 1180 px — у порога двух столбцов.
 * Нарушение — элемент виден за краем своей карточки, и его не подрезает прокручиваемый
 * предок внутри карточки; плюс горизонтальная прокрутка страницы. Список маршрутов —
 * e2e/routes.ts (общий с гоном правил).
 */
const WIDTHS = [970, 1180]

/** элементы, вышедшие за края видимых карточек main и не подрезанные внутри карточки */
async function blockOverflows(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector('main')
    if (!main) return ['нет main']
    const out: string[] = []
    const reported: Element[] = []
    for (const card of Array.from(main.querySelectorAll<HTMLElement>('.p-card'))) {
      if (!card.checkVisibility()) continue
      const cr = card.getBoundingClientRect()
      if (!cr.width) continue
      for (const el of Array.from(card.querySelectorAll<HTMLElement>('*'))) {
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue // внутренности схемы
        if (reported.some((p) => p.contains(el))) continue // уже назван внешний элемент
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height || getComputedStyle(el).position === 'fixed') continue
        if (r.right <= cr.right + 1 && r.left >= cr.left - 1) continue
        let a = el.parentElement, clipped = false
        while (a && a !== card) {
          if (getComputedStyle(a).overflowX !== 'visible') {
            const ar = a.getBoundingClientRect()
            if (ar.right <= cr.right + 1 && ar.left >= cr.left - 1) { clipped = true; break }
          }
          a = a.parentElement
        }
        if (!clipped) {
          const over = Math.round(Math.max(r.right - cr.right, cr.left - r.left))
          const name = [el.tagName.toLowerCase(), ...el.classList].slice(0, 3).join('.')
          out.push(`${(card.querySelector('.p-card-title')?.textContent ?? 'блок').trim().slice(0, 40)}: ${name} на ${over} px`)
          reported.push(el)
        }
      }
    }
    const pageScroll = document.documentElement.scrollWidth - window.innerWidth
    if (pageScroll > 0) out.push(`страница прокручивается по горизонтали на ${pageScroll} px`)
    return [...new Set(out)]
  })
}

test.describe('содержимое блока — в границах блока (К17)', () => {
  test('админ: маршруты-разделы при 970 px и 1180 px', async ({ page }) => {
    test.setTimeout(300_000)
    await page.setViewportSize({ width: WIDTHS[0]!, height: 1000 })
    await login(page, USERS.admin)
    const offences: string[] = []
    for (const route of SECTION_ROUTES) {
      await page.goto(`/#${route}`)
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
      await page.locator('.p-datatable-mask').first().waitFor({ state: 'detached', timeout: 5000 })
        .catch(() => {})
      await page.waitForTimeout(300)
      for (const width of WIDTHS) {
        // смена ширины без перезагрузки: раскладка и графики перестраиваются ResizeObserver'ом
        await page.setViewportSize({ width, height: 1000 })
        await page.waitForTimeout(width === WIDTHS[0] ? 0 : 300)
        offences.push(...(await blockOverflows(page)).map((o) => `${route} @${width}: ${o}`))
      }
    }
    expect(offences, 'содержимое блока — в границах блока').toEqual([])
  })
})

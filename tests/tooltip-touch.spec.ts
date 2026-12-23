import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startTooltipTouch } from '../src/composables/useTooltipTouch'

// Подсказка на касании и на узком экране (openspec: adaptive-layout): тап показывает её
// (PrimeVue гасит подсказку кликом того же тапа), тап мимо гасит; на ширине до 800 px подсказка
// в окне с полями, стрелка — на цель. PrimeVue здесь заменена её событиями и готовыми узлами.
const realMatchMedia = window.matchMedia
const realInnerWidth = window.innerWidth
const realRaf = window.requestAnimationFrame
// кадры слежения — руками: один ждущий кадр, следующий — по вызову
let frame: FrameRequestCallback | null = null
const nextFrame = () => { const pending = frame; frame = null; pending?.(16) }
// стаб из tests/setup.ts всегда «широкий» (matches: false) — для узкого подменяем на время теста
function stubMatchMedia(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches, media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}
function narrow(innerWidth: number) {
  Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true, writable: true })
  stubMatchMedia(true)
}

/** цель подсказки: PrimeVue помечает её data-pd-tooltip, слушает mouseenter/mouseleave */
function target(): HTMLElement & { show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn> } {
  const el = document.createElement('span') as ReturnType<typeof target>
  el.setAttribute('data-pd-tooltip', '')
  el.show = vi.fn()
  el.hide = vi.fn()
  el.addEventListener('mouseenter', el.show as EventListener)
  el.addEventListener('mouseleave', el.hide as EventListener)
  document.body.append(el)
  return el
}
const fire = (el: EventTarget, type: string, pointerType?: string) => {
  const event = new Event(type, { bubbles: true })
  if (pointerType) Object.defineProperty(event, 'pointerType', { value: pointerType })
  el.dispatchEvent(event)
}
const rect = (el: Element, left: number, width: number, top = 0) =>
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ left, width, right: left + width, top } as DOMRect)

/** узел подсказки, какой создаёт PrimeVue */
function tooltip(cls: string, left: number, width: number, top = 0): HTMLElement {
  const tip = document.createElement('div')
  tip.className = `p-component p-tooltip ${cls}`
  tip.innerHTML = '<div data-pc-section="arrow"></div><div class="p-tooltip-text">Кто: Логинов Пётр</div>'
  rect(tip, left, width, top)
  document.body.append(tip)
  return tip
}
const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }

// порядок тестов перемешан (vitest): каждый ставит и снимает обработчики сам — состояние модуля
// (момент касания, цель открытой тапом подсказки) не переходит в следующий тест
let stop: () => void = () => undefined
beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  window.requestAnimationFrame = ((cb: FrameRequestCallback) => { frame = cb; return 1 }) as typeof window.requestAnimationFrame
  stop = startTooltipTouch()
})
afterEach(() => {
  stop()
  window.requestAnimationFrame = realRaf
  window.scrollY = 0
  window.scrollX = 0
  vi.useRealTimers()
  window.matchMedia = realMatchMedia
  Object.defineProperty(window, 'innerWidth', { value: realInnerWidth, configurable: true, writable: true })
})

describe('подсказка на касании', () => {
  it('тап по цели: после клика той же цели приходит mouseenter — PrimeVue покажет подсказку', () => {
    const host = target()
    fire(host, 'click', 'touch')
    expect(host.show, 'сразу — нет: сначала отработает обработчик клика').not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(host.show).toHaveBeenCalledTimes(1)
  })

  it('клик мышью подсказку не показывает', () => {
    const host = target()
    fire(host, 'click')
    vi.runAllTimers()
    expect(host.show).not.toHaveBeenCalled()
  })

  it('клик без pointerType после касания (Safari) — тоже тап', () => {
    const host = target()
    fire(host, 'pointerdown', 'touch')
    vi.runAllTimers()
    fire(host, 'click')
    vi.runAllTimers()
    expect(host.show).toHaveBeenCalledTimes(1)
  })

  it('тап мимо гасит подсказку, открытую тапом; тап по другой цели — гасит прежнюю и показывает новую', () => {
    const first = target()
    fire(first, 'click', 'touch')
    vi.runAllTimers()
    const other = target()
    fire(other, 'pointerdown', 'touch')
    fire(other, 'click', 'touch')
    vi.runAllTimers()
    expect(first.hide).toHaveBeenCalledTimes(1)
    expect(other.show).toHaveBeenCalledTimes(1)
    // повторный тап по той же цели подсказку не гасит
    fire(other, 'pointerdown', 'touch')
    expect(other.hide).not.toHaveBeenCalled()
    fire(document.body, 'pointerdown', 'touch')
    expect(other.hide).toHaveBeenCalledTimes(1)
  })
})

describe('подсказка на узком экране', () => {
  it('широкая подсказка за левым краем — в окне с полями 8 px, по самой длинной строке, стрелка на цель', async () => {
    narrow(390)
    const host = target()
    rect(host, 276, 16)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-top', -44, 335)
    await settle()
    expect(tip.style.width).toBe('max-content')
    expect(tip.style.left).toBe('8px')
    expect(tip.querySelector<HTMLElement>('[data-pc-section="arrow"]')!.style.left).toBe('276px')
  })

  it('подсказка за правым краем — сдвинута в окно, стрелка остаётся на цели', async () => {
    narrow(390)
    const host = target()
    rect(host, 360, 24)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-top', 348, 200)
    await settle()
    expect(tip.style.left).toBe(`${390 - 200 - 8}px`)
    // цель правее края подсказки — стрелка прижата к её правому краю
    expect(tip.querySelector<HTMLElement>('[data-pc-section="arrow"]')!.style.left).toBe('184px')
  })

  it('сбоку от цели (left/right): в окно ставится, стрелку не двигает', async () => {
    narrow(390)
    const host = target()
    rect(host, 376, 16)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-right', 392, 200)
    await settle()
    expect(tip.style.left).toBe('182px')
    expect(tip.querySelector<HTMLElement>('[data-pc-section="arrow"]')!.style.left).toBe('')
  })

  it('цель сдвинулась после показа (таблица досоздала ширины колонок) — подсказка следует за ней', async () => {
    narrow(390)
    const host = target()
    rect(host, 276, 16)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-top', -44, 335)
    rect(tip, -44, 335, 565) // top = 565, высота подсказки 60
    await settle()
    expect(tip.style.left).toBe('8px')
    nextFrame() // первый кадр слежения запоминает положение цели
    rect(host, 295, 16, -60) // цель уехала вправо на 19 px и вверх на 60
    nextFrame()
    expect(tip.style.left, 'сдвинута вслед за целью').toBe('27px')
    expect(tip.style.top, 'по высоте — как была относительно цели').toBe('505px')
    expect(tip.querySelector<HTMLElement>('[data-pc-section="arrow"]')!.style.left).toBe('276px')
  })

  it('страница прокручена: подсказка стоит в координатах документа, а не окна', async () => {
    narrow(390)
    Object.defineProperty(window, 'scrollY', { value: 500, configurable: true, writable: true })
    Object.defineProperty(window, 'scrollX', { value: 12, configurable: true, writable: true })
    const host = target()
    rect(host, 276, 16, 100)
    fire(host, 'mouseover')
    tooltip('p-tooltip-top', -44, 335, 140) // PrimeVue поставила ниже цели
    await settle()
    const tip = document.querySelector('.p-tooltip') as HTMLElement
    expect(tip.style.left).toBe(`${8 + 12}px`)
    expect(tip.style.top).toBe(`${100 + 40 + 500}px`)
  })

  it('подсказку убрали из страницы — слежение останавливается', async () => {
    narrow(390)
    const host = target()
    rect(host, 276, 16)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-top', -44, 335)
    await settle()
    nextFrame()
    tip.remove()
    nextFrame()
    expect(frame, 'новых кадров не заказано').toBeNull()
  })

  it('широкий экран: подсказку не трогает', async () => {
    stubMatchMedia(false)
    const host = target()
    rect(host, 1100, 16)
    fire(host, 'mouseover')
    const tip = tooltip('p-tooltip-top', -44, 431)
    await settle()
    expect(tip.style.left).toBe('')
    expect(tip.style.width).toBe('')
  })
})

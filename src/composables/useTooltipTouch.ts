/**
 * Подсказка на касании и на узком экране (openspec: adaptive-layout).
 *
 * PrimeVue показывает подсказку по mouseenter (с задержкой 0) и гасит по click: тап на телефоне
 * делает и то и другое, подсказку было не открыть. Здесь тап показывает её, тап мимо — гасит.
 * На ширине до 800 px (порог каркаса) подсказка ставится в окно с полями: PrimeVue переворачивает
 * её только вверх-вниз, вбок она уезжает за край; стрелка остаётся на цели. Пока подсказка
 * открыта, она следует за целью — таблицы досоздают ширины колонок уже после открытия.
 * Внутренности PrimeVue не трогаются — только её события и готовые узлы.
 */
const NARROW = '(max-width: 800px)'
const MARGIN = 8
const TOUCH_WINDOW_MS = 700

let lastTouchAt = -Infinity
let shownByTap: HTMLElement | null = null
let lastHost: HTMLElement | null = null

interface Placed { host: HTMLElement | null; dx: number; dy: number; seen: string }
const placed = new WeakMap<HTMLElement, Placed>()

function hostOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? (target.closest('[data-pd-tooltip]') as HTMLElement | null) : null
}

/** касание: у клика pointerType touch (Chromium) или только что был touch-pointerdown (Safari) */
function isTouch(event: Event): boolean {
  return (event as PointerEvent).pointerType === 'touch' || performance.now() - lastTouchAt < TOUCH_WINDOW_MS
}

const inWindow = (left: number, width: number) =>
  Math.min(Math.max(MARGIN, left), window.innerWidth - width - MARGIN)

/** первое размещение: где поставила PrimeVue, запоминается относительно цели */
function place(tip: HTMLElement, box: DOMRect): Placed {
  const host = lastHost
  const r = host?.getBoundingClientRect()
  const record = { host, dx: inWindow(box.left, box.width) - (r?.left ?? 0), dy: box.top - (r?.top ?? 0), seen: '' }
  placed.set(tip, record)
  return record
}

/** в окне с полями; стрелка — на цель (подсказке сбоку от цели стрелку не двигает).
 *  Меры — в координатах окна, а подсказка лежит в body абсолютом — ставим в координатах документа */
function fit(tip: HTMLElement): void {
  tip.style.width = 'max-content'
  const box = tip.getBoundingClientRect()
  const { host, dx, dy } = placed.get(tip) ?? place(tip, box)
  if (!host) {
    tip.style.left = `${inWindow(box.left, box.width) + window.scrollX}px`
    return
  }
  const r = host.getBoundingClientRect()
  const left = inWindow(r.left + dx, box.width)
  tip.style.left = `${left + window.scrollX}px`
  tip.style.top = `${r.top + dy + window.scrollY}px`
  const side = tip.classList.contains('p-tooltip-left') || tip.classList.contains('p-tooltip-right')
  const arrow = tip.querySelector<HTMLElement>('[data-pc-section="arrow"]')
  if (!arrow || side) return
  const onHost = r.left + r.width / 2 - left
  arrow.style.left = `${Math.min(Math.max(onHost, 16), box.width - 16)}px`
}

/** пока подсказка открыта — каждый кадр сверять положение цели: сдвинулась — поставить заново */
function follow(tip: HTMLElement): void {
  const record = placed.get(tip)
  if (!tip.isConnected || !record) return
  const r = record.host?.getBoundingClientRect()
  const seen = r ? `${r.left}|${r.top}|${r.width}` : ''
  if (seen !== record.seen) {
    record.seen = seen
    fit(tip)
  }
  window.requestAnimationFrame(() => follow(tip))
}

/** запустить на старте приложения; возврат — остановка (снять слушателей и наблюдателя) */
export function startTooltipTouch(): () => void {
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return
    lastTouchAt = performance.now()
    if (shownByTap && !shownByTap.contains(event.target as Node)) {
      shownByTap.dispatchEvent(new MouseEvent('mouseleave'))
      shownByTap = null
    }
  }
  const onMouseOver = (event: MouseEvent) => {
    const host = hostOf(event.target)
    if (host) lastHost = host
  }
  const onClick = (event: MouseEvent) => {
    const host = hostOf(event.target)
    if (!host || !isTouch(event)) return
    // после обработчиков самого клика: PrimeVue уже погасила подсказку этим же тапом
    setTimeout(() => {
      lastHost = host
      shownByTap = host
      host.dispatchEvent(new MouseEvent('mouseenter'))
    }, 0)
  }
  const observer = new MutationObserver((records) => {
    if (!window.matchMedia(NARROW).matches) return
    for (const { addedNodes } of records) {
      addedNodes.forEach((node) => {
        if (node instanceof HTMLElement && node.classList.contains('p-tooltip')) {
          fit(node)
          window.requestAnimationFrame(() => follow(node))
        }
      })
    }
  })
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('mouseover', onMouseOver, true)
  document.addEventListener('click', onClick, true)
  observer.observe(document.body, { childList: true })
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('mouseover', onMouseOver, true)
    document.removeEventListener('click', onClick, true)
    observer.disconnect()
    lastTouchAt = -Infinity
    shownByTap = null
    lastHost = null
  }
}

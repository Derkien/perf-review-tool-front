/** Попап у значка схемы (SVG или кнопки под ней): позиция — в пикселях корня схемы.
 *  PrimeVue Popover к SVG-элементам не привязывается (улетает «в потолок») — попап
 *  свой, абсолютный, в корне схемы; координаты viewBox пересчитываются в пиксели.
 *  Общая композиция для схемы цикла и графиков машин раздела. */
import { onBeforeUnmount, onMounted, ref, toValue, type MaybeRefOrGetter, type Ref } from 'vue'

export type SvgPopover<T> = T & { style: Record<string, string> }

/** viewBoxWidth — ширина viewBox схемы в её единицах (число или геттер: у графика машины
 *  она своя у каждой раскладки) */
export function useSvgPopover<T extends object>(
  hostEl: Ref<HTMLElement | null>, viewBoxWidth: MaybeRefOrGetter<number>, popWidth = 400,
) {
  const pop = ref<SvgPopover<T> | null>(null)

  /** поставить попап телом body так, чтобы его край был у точки (px, py) корня схемы */
  function placeAtPx(px: number, py: number, body: T) {
    if (!hostEl.value) return
    const hostW = hostEl.value.clientWidth
    const width = Math.min(popWidth, hostW - 16)
    // вправо от значка, если там влезает, иначе влево
    const left = px + 14 + width <= hostW - 8 ? px + 14 : Math.max(8, px - width - 14)
    const top = Math.max(4, Math.min(hostEl.value.clientHeight - 240, py - 40))
    pop.value = { ...body, style: { left: `${left}px`, top: `${top}px`, width: `${width}px` } }
  }

  /** значок внутри SVG: координаты viewBox → пиксели контейнера */
  function placeAtSvg(ev: Event, svgX: number, svgY: number, body: T) {
    const svg = (ev.currentTarget as Element).closest('svg')
    if (!svg || !hostEl.value) return
    const rect = svg.getBoundingClientRect()
    const host = hostEl.value.getBoundingClientRect()
    const scale = rect.width / toValue(viewBoxWidth)
    placeAtPx(svgX * scale + (rect.left - host.left), svgY * scale + (rect.top - host.top), body)
  }

  /** кнопка вне SVG внутри корня схемы: центр её нижнего края */
  function placeAtEl(ev: Event, body: T) {
    const el = ev.currentTarget as HTMLElement
    const host = hostEl.value?.getBoundingClientRect()
    if (!host) return
    const r = el.getBoundingClientRect()
    placeAtPx(r.left - host.left + r.width / 2, r.top - host.top + r.height, body)
  }

  function close() { pop.value = null }
  // клик вне попапа закрывает его; клики по значкам останавливают всплытие
  onMounted(() => window.addEventListener('click', close))
  onBeforeUnmount(() => window.removeEventListener('click', close))

  return { pop, placeAtSvg, placeAtEl, close }
}

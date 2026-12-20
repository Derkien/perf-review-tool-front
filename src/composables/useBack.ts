import { useRouter } from 'vue-router'

/**
 * «Откуда ушёл — туда и пришёл» (заказчик 20.12; ui-design-system «Возврат — по цепочке
 * входа»): возврат из карточки к списку идёт назад по истории, если пришли со страницы
 * списка, — возвращается та же запись истории, фильтры списка на месте, а цепочка не
 * зарастает повторными «список → карточка → список». По прямой ссылке (уведомление,
 * рефреш) истории под списком нет — открывается список.
 */
/** адрес — сам раздел или страница внутри него (не другой раздел с тем же началом пути) */
export const isUnder = (fullPath: string, base: string) =>
  fullPath === base || fullPath.startsWith(`${base}?`) || fullPath.startsWith(`${base}/`)

export function useBack(parent: string) {
  const router = useRouter()
  return () => {
    const back = String(window.history.state?.back ?? '')
    if (isUnder(back, parent) && back !== router.currentRoute.value.fullPath) router.back()
    else void router.push(parent)
  }
}

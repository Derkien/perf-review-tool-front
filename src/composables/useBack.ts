import { useRouter, type Router } from 'vue-router'

/**
 * «Откуда ушёл — туда и пришёл» (заказчик 20.12; ui-design-system «Возврат — по цепочке
 * входа»): возврат из карточки к списку идёт назад по истории, если пришли со страницы
 * списка, — возвращается та же запись истории, фильтры списка на месте, а цепочка не
 * зарастает повторными «список → карточка → список». По прямой ссылке (уведомление,
 * рефреш) истории под списком нет — открывается список.
 *
 * Подпись не врёт: назад по истории — только когда предыдущая запись истории и есть
 * названное место (тот же путь; фильтры — любые). Страница внутри раздела местом не
 * считается: иначе закрытая страница пакета импорта (`/imports/<тип>?draft=N`, теперь
 * `/imports/<тип>/<id>`) открывалась снова родительской крошкой страницы направления,
 * а «К запускам» из карточки возвращал в пустую форму запуска.
 *
 * router — для вызова вне setup (крошка-родитель AppBreadcrumbs кликает в обработчике
 * события, где useRouter уже не достать); компоненты в setup второго аргумента не передают.
 */
const pathOf = (fullPath: string) => fullPath.split(/[?#]/, 1)[0] ?? ''

/**
 * «Чужая» запись истории — адрес сменил браузер, без роутера (диплинк открытой вкладкой:
 * ссылка гида, адрес из закладки). Запись приходит без состояния, и vue-router дописывает
 * ей «откуда» прежней записи: там список, а физически под ней — та же карточка, и крошка
 * уходила назад в карточку вместо списка (23.12, e2e должностей АМТ). Под новой записью —
 * маршрут, с которого ушли; пока стоим на чужой записи, возвращаем его в state.back (каждая
 * замена адреса — редирект диплинка, вкладка карточки — пишет туда «откуда» из памяти роутера).
 *
 * Раньше обработчика vue-router не встать: на самой цели (window) слушатели работают по
 * порядку подписки, фаза перехвата ничего не меняет (проверено в Chromium 23.12). Считаем
 * с тем, что он уже отработал: навигация по новой записи с синхронными гвардами завершена
 * тут же, в том же событии.
 *
 * Подключается при создании роутера (`router/index.ts`): событие должно быть услышано, даже
 * если крошку ещё ни разу не нажимали. В компоненте крошек нельзя: тесты каркаса мокают
 * роутер частично (без `afterEach`) — его вызов на монтаже ронял 31 тест.
 */
let wired: Router | null = null
let foreignBack: string | null = null
let lastPosition: number | null = null
let lastLength = 0
/** маршрут, с которого ушла последняя завершённая навигация роутера */
let lastFrom = ''

type HistoryState = { back?: string; position?: number } | null

export function watchForeignEntries(router: Router) {
  if (wired === router || typeof window === 'undefined') return
  wired = router
  lastLength = window.history.length
  window.addEventListener('popstate', (e: PopStateEvent) => {
    if (e.state !== null) {
      foreignBack = null // шаг по истории браузера: стоим на записи роутера, её «откуда» честное
      return
    }
    // браузер добавил запись (без состояния). С синхронными гвардами роутер уже провёл
    // навигацию — и afterEach запомнил «откуда» (длину истории он записал тоже, роста нет);
    // с асинхронными навигация ещё идёт, история уже выросла, а текущий маршрут прежний
    foreignBack = window.history.length > lastLength ? router.currentRoute.value.fullPath : lastFrom
    const state = window.history.state as HistoryState
    if (state) window.history.replaceState({ ...state, back: foreignBack }, '')
  })
  // своя запись отличается позицией (чужая наследует позицию прежней — замены адреса
  // её не меняют); отказ и перенаправление навигации адреса не трогают — не сбрасывают
  router.afterEach((_to, from) => {
    lastFrom = from.fullPath
    const state = window.history.state as HistoryState
    const position = typeof state?.position === 'number' ? state.position : null
    if (foreignBack !== null) {
      if (position === null || position !== lastPosition) foreignBack = null
      else if (state && state.back !== foreignBack) window.history.replaceState({ ...state, back: foreignBack }, '')
    }
    lastPosition = position
    lastLength = window.history.length
  })
}

export function useBack(parent: string, router: Router = useRouter()) {
  return () => {
    const back = String(window.history.state?.back ?? '')
    if (pathOf(back) === parent && back !== router.currentRoute.value.fullPath) router.back()
    else void router.push(parent)
  }
}

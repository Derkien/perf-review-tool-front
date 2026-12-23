import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'

/** «Возврат — по цепочке входа» (openspec: ui-rules-guard): из списка — назад по истории,
 *  по прямой ссылке — к списку. */

const nav = { back: vi.fn(), push: vi.fn() }
/** роутеры, которым роутер приложения подключил слежку (тест подключения — vi.doMock) */
const wired = vi.hoisted(() => ({ routers: [] as unknown[] }))
let current = '/admin/incoming/5'
/** afterEach роутера — хук useBack возвращает честное «откуда» чужой записи истории */
let afterHook: ((to: unknown, from: unknown, failure: unknown) => void) | null = null
const router = {
  back: nav.back, push: nav.push,
  currentRoute: { get value() { return { fullPath: current } } },
  afterEach: (fn: typeof afterHook) => { afterHook = fn; return () => {} },
}
vi.mock('vue-router', () => ({ useRouter: () => router }))

const { useBack, watchForeignEntries } = await import('../src/composables/useBack')

/** vue-router хранит предыдущий адрес страницы в history.state.back */
function cameFrom(fullPath: string | null) {
  window.history.replaceState(fullPath ? { back: fullPath } : {}, '')
}

/** подделка vue-router на popstate без состояния: пишет новой записи «откуда» прежней записи
 *  (из своей памяти — там список) и с синхронными гвардами завершает навигацию тут же, в том
 *  же событии. Обычный слушатель, подписанный раньше слежки — роутер создаётся до монтажа
 *  крошек, а на window слушатели работают по порядку подписки. 23.12: хелпер, звавший popstate
 *  раньше afterEach, был зелёным при красном e2e */
let browserOpened = { to: '', position: 0, finishes: true }
window.addEventListener('popstate', (e) => {
  if (e.state !== null) return
  window.history.replaceState({ back: '/admin/incoming', current: browserOpened.to, position: browserOpened.position }, '')
  if (!browserOpened.finishes) return // асинхронный гвард: навигация дойдёт до конца позже
  const from = current // роутер помнит, откуда шла навигация
  current = browserOpened.to
  afterHook!({ fullPath: current }, { fullPath: from }, undefined)
})

/** браузер сменил адрес сам (диплинк открытой вкладкой): новая запись истории без состояния;
 *  гвард диплинка ведёт дальше перенаправлением — и эта замена адреса снова пишется
 *  из памяти роутера */
function foreignEntry(from: string, to: string, position: number, finishes = true) {
  // как в приложении: слежка подключена при создании роутера, до первого клика (тест
  // самодостаточен — vitest перетасовывает тесты); мок роутера частичный
  watchForeignEntries(router as unknown as Router)
  current = from
  window.history.replaceState({ back: '/admin/incoming', current: from, position }, '')
  afterHook!({ fullPath: from }, { fullPath: '/admin/incoming' }, undefined) // роутер пришёл на эту запись — позиция запомнена
  const length = window.history.length
  window.history.pushState(null, '', `#${to}`)
  expect(window.history.length).toBeGreaterThan(length)
  browserOpened = { to, position, finishes }
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
  if (!finishes) return
  const writtenByRouter = () =>
    window.history.replaceState({ back: '/admin/incoming', current: to, position }, '')
  writtenByRouter()
  afterHook!({ fullPath: to }, { fullPath: from }, { type: 2 }) // навигация диплинка перенаправлена
  writtenByRouter()
  afterHook!({ fullPath: to }, { fullPath: from }, undefined)
}

beforeEach(() => {
  nav.back.mockReset()
  nav.push.mockReset()
  current = '/admin/incoming/5'
  // стоим на своей записи истории (предыдущий тест мог оставить чужую)
  window.dispatchEvent(new PopStateEvent('popstate', { state: { back: null } }))
})

describe('useBack', () => {
  it('пришли из списка — назад по истории, без новой записи', () => {
    cameFrom('/admin/incoming?type=staff')
    useBack('/admin/incoming')()
    expect(nav.back).toHaveBeenCalledOnce()
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('пришли не из списка (уведомление, другая страница) — открывается список', () => {
    cameFrom('/notifications')
    useBack('/admin/incoming')()
    expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
    expect(nav.back).not.toHaveBeenCalled()
  })

  it('прямая ссылка (истории нет) — открывается список', () => {
    cameFrom(null)
    useBack('/admin/schemas')()
    expect(nav.push).toHaveBeenCalledWith('/admin/schemas')
  })

  it('адрес с тем же началом пути, но не раздел — не считается списком', () => {
    cameFrom('/admin/incoming-events/5')
    useBack('/admin/incoming')()
    expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
  })

  it('подпись не врёт: назад — только если предыдущая запись и есть названное место, страница внутри раздела — не раздел',
    () => {
      // петля (20.12): закрыли мастер импорта → страница направления → «К импорту данных»
      // открывал мастер снова: страница внутри раздела считалась самим разделом
      current = '/imports/staff'
      cameFrom('/imports/staff?draft=5')
      useBack('/imports')()
      expect(nav.push).toHaveBeenCalledWith('/imports')
      expect(nav.back).not.toHaveBeenCalled()

      // то же у запуска: из мастера запуска «К запускам» возвращал в пустую форму
      current = '/admin/reassessment/12'
      cameFrom('/admin/reassessment/new')
      useBack('/admin/reassessment')()
      expect(nav.push).toHaveBeenCalledWith('/admin/reassessment')
      expect(nav.back).not.toHaveBeenCalled()

      // карточка → карточка: «К пакетам импорта» ведёт к списку, а не к прежней карточке
      cameFrom('/admin/incoming/7')
      useBack('/admin/incoming')()
      expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
      expect(nav.back).not.toHaveBeenCalled()
    })

  it('страница направления под мастером — то же место: закрытие мастера возвращается на неё', () => {
    current = '/imports/staff?draft=5'
    cameFrom('/imports/staff?tab=drafts')
    useBack('/imports/staff')()
    expect(nav.back).toHaveBeenCalledOnce()
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('чужая запись истории (диплинк открытой вкладкой): под ней карточка, а state.back называет списком — открывается список',
    () => {
      // 23.12, e2e должностей АМТ: список → карточка → ссылка гида с ?tab=market → крошка
      // «назад» возвращала в карточку: физически под чужой записью карточка, а не список
      foreignEntry('/admin/incoming/5', '/admin/incoming/5?tab=market', 1)
      useBack('/admin/incoming')()
      expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
      expect(nav.back).not.toHaveBeenCalled()
      // «откуда» чужой записи исправлено в state — соседняя запись
      expect(window.history.state.back).toBe('/admin/incoming/5')
    })

  it('на чужой записи замена адреса (вкладка карточки) снова берёт «откуда» из памяти роутера — крошка всё равно открывает список',
    () => {
      foreignEntry('/admin/incoming/5', '/admin/incoming/5?tab=market', 1)
      window.history.replaceState({ back: '/admin/incoming', current: '/admin/incoming/5?tab=pay', position: 1 }, '')
      current = '/admin/incoming/5?tab=pay'
      afterHook!({ fullPath: current }, { fullPath: '/admin/incoming/5?tab=market' }, undefined)
      useBack('/admin/incoming')()
      expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
      expect(nav.back).not.toHaveBeenCalled()
    })

  it('ушли с чужой записи push\'ом на свою — «откуда» своей записи не переписывается, возврат снова по истории', () => {
    foreignEntry('/admin/incoming/5', '/admin/incoming/5?tab=market', 1)
    window.history.pushState({ back: '/admin/incoming', current: '/admin/incoming/7', position: 2 }, '')
    current = '/admin/incoming/7'
    afterHook!({ fullPath: current }, { fullPath: '/admin/incoming/5?tab=market' }, undefined)
      expect(window.history.state.back).toBe('/admin/incoming') // «откуда» своей записи — от роутера
      useBack('/admin/incoming')()
      expect(nav.back).toHaveBeenCalledOnce()
      expect(nav.push).not.toHaveBeenCalled()
    })

  it('навигация по чужой записи ещё идёт (асинхронный гвард): «откуда» — прежний текущий маршрут, и оно не теряется к концу навигации',
    () => {
      // событие слышно, пока роутер ждёт гвард: истории уже выросла, маршрут ещё прежний
      foreignEntry('/admin/incoming/5', '/admin/incoming/5?tab=market', 1, false)
      expect(window.history.state.back).toBe('/admin/incoming/5')
      current = '/admin/incoming/5?tab=market'
      afterHook!({ fullPath: current }, { fullPath: '/admin/incoming/5' }, undefined)
      useBack('/admin/incoming')()
      expect(nav.push).toHaveBeenCalledWith('/admin/incoming')
      expect(nav.back).not.toHaveBeenCalled()
    })

  it('слежку подключает роутер при своём создании (router/index.ts) — ровно один раз, самим роутером', async () => {
    // в компоненте крошек нельзя: тесты каркаса мокают роутер частично, без afterEach
    const created: Record<string, unknown>[] = []
    wired.routers.length = 0
    vi.resetModules()
    vi.doMock('vue-router', async (original) => ({
      ...await original<typeof import('vue-router')>(),
      // сам роутер — заглушка без окна и истории: настоящий повесил бы popstate этого файла
      // и перетирал бы состояние чужой записи в следующих тестах
      createRouter: () => {
        const stub = { afterEach: vi.fn(), beforeEach: vi.fn(), onError: vi.fn(), push: vi.fn(), back: vi.fn() }
        created.push(stub)
        return stub
      },
      createWebHashHistory: () => ({}),
    }))
    vi.doMock('../src/composables/useBack', async (original) => {
      const actual = await original<typeof import('../src/composables/useBack')>()
      return { ...actual, watchForeignEntries: (r: unknown) => { wired.routers.push(r) } }
    })
    await import('../src/router')
    // моки этого теста не достаются следующим
    vi.doUnmock('../src/composables/useBack')
    vi.doMock('vue-router', async (original) => ({
      ...await original<typeof import('vue-router')>(), useRouter: () => router,
    }))
    expect(wired.routers).toEqual(created)
    expect(created).toHaveLength(1)
  })
})

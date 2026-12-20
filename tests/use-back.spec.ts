import { beforeEach, describe, expect, it, vi } from 'vitest'

/** «Возврат — по цепочке входа» (openspec: ui-rules-guard): из списка — назад по истории,
 *  по прямой ссылке — к списку. */

const nav = { back: vi.fn(), push: vi.fn() }
let current = '/admin/incoming/5'
vi.mock('vue-router', () => ({
  useRouter: () => ({ back: nav.back, push: nav.push, currentRoute: { get value() { return { fullPath: current } } } }),
}))

const { useBack } = await import('../src/composables/useBack')

/** vue-router хранит предыдущий адрес страницы в history.state.back */
function cameFrom(fullPath: string | null) {
  window.history.replaceState(fullPath ? { back: fullPath } : {}, '')
}

beforeEach(() => {
  nav.back.mockReset()
  nav.push.mockReset()
  current = '/admin/incoming/5'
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
})

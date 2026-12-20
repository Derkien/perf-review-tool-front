// Мок localStorage для jsdom-окружения (node без --localstorage-file его не даёт)
import { afterAll } from 'vitest'

const store = new Map<string, string>()

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => void store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size },
  },
})

// sessionStorage — те же jsdom-грабли: память визита («последний раздел админки»,
// ключ prtool.admin.lastSection) читается и в юнит-тестах
const sessionStore = new Map<string, string>()
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => sessionStore.get(k) ?? null,
    setItem: (k: string, v: string) => void sessionStore.set(k, String(v)),
    removeItem: (k: string) => void sessionStore.delete(k),
    clear: () => void sessionStore.clear(),
    key: (i: number) => Array.from(sessionStore.keys())[i] ?? null,
    get length() { return sessionStore.size },
  },
})

// jsdom не даёт matchMedia (нужен PrimeVue-темой/ripple) — минимальный стаб
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: () => undefined, removeListener: () => undefined,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

// PrimeVue TabList обновляет полосу активной вкладки таймером на 150 мс и при
// размонтировании его не снимает: таймер, назначенный последним тестом файла, срабатывал
// уже после сноса jsdom — «HTMLElement is not defined» ронял прогон (флака гейта 20.12).
// Даём таймерам файла дойти до конца, пока окружение живо: один раз на файл
afterAll(async () => { await new Promise((resolve) => setTimeout(resolve, 160)) })

// jsdom не даёт ResizeObserver (TabList/Select PrimeVue) — минимальный стаб
if (typeof globalThis.ResizeObserver === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  globalThis.ResizeObserver = class {
    observe() { /* noop */ }
    unobserve() { /* noop */ }
    disconnect() { /* noop */ }
  } as unknown as typeof ResizeObserver
}

// jsdom не раскладывает страницу и не даёт scrollIntoView (доведение текущего пункта
// меню админки до глаз на низком экране) — минимальный стаб
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => undefined
}

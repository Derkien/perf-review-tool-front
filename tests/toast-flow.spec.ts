import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { enableAutoUnmount, mount, config } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import App from '../src/App.vue'

/**
 * Поток ошибок (приказ 22.12, order:98: «тосты не дублируй… прокликивать их ваще не
 * удобно нихера =(, когда их много»): глобальный канал (raise() → событие
 * prtool:api-error → тост в App.vue) — одна ошибка с тем же текстом не показывается,
 * пока жив предыдущий тост; живых ошибок не больше трёх — старейший схлопывается;
 * контейнер тостов прозрачен для кликов по странице. Дублирующие компонентные тосты
 * ошибок сняты в своей зоне (отчёт SHELL), по чужим файлам — список контроллеру.
 */
const h = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: h.add, remove: h.remove }) }))

config.global.config.warnHandler = () => undefined

function apiError(message: string, url = '/api/v1/x') {
  window.dispatchEvent(new CustomEvent('prtool:api-error', { detail: { message, url } }))
}

function mountApp() {
  return mount(App, { global: { plugins: [[PrimeVue, { theme: { preset: Aura } }]] } })
}

/** id живых тостов: все добавленные минус снятые */
function aliveIds(): string[] {
  const added = h.add.mock.calls.map((args) => String((args[0] as { id: number }).id))
  const removed = h.remove.mock.calls.map((args) => String((args[0] as { id: number }).id))
  return added.filter((id) => !removed.includes(id))
}

beforeEach(() => {
  h.add.mockClear()
  h.remove.mockClear()
  // корень читает хранилище auth (ключ раздела — пользователь)
  localStorage.clear()
  setActivePinia(createPinia())
})

enableAutoUnmount(afterEach)

describe('поток ошибок — один тост на текст', () => {
  it('5 одинаковых ошибок подряд — один тост', () => {
    mountApp()
    for (let i = 0; i < 5; i++) apiError('сотрудник не найден')
    expect(h.add).toHaveBeenCalledTimes(1)
    expect(h.remove).not.toHaveBeenCalled()
    expect(aliveIds()).toHaveLength(1)
  })

  it('тот же текст от другого адреса — тоже не дубль (ключ — текст ошибки)', () => {
    mountApp()
    apiError('сотрудник не найден', '/api/v1/staff/employees/1')
    apiError('сотрудник не найден', '/api/v1/staff/employees/2')
    expect(h.add).toHaveBeenCalledTimes(1)
  })
})

describe('поток ошибок — не больше трёх на экране', () => {
  it('5 разных ошибок — старейшие схлопываются, живых осталось три', () => {
    mountApp()
    for (const message of ['первая', 'вторая', 'третья', 'четвёртая', 'пятая']) apiError(message)
    expect(h.add).toHaveBeenCalledTimes(5)
    expect(h.remove).toHaveBeenCalledTimes(2)
    expect(aliveIds()).toHaveLength(3)
    // схлопывается старейший: живы последние три текста
    expect(h.add).toHaveBeenLastCalledWith(expect.objectContaining(
      { severity: 'error', detail: 'пятая' }))
  })
})

describe('тосты не перекрывают клики по странице', () => {
  it('контейнер прозрачен для указателя, кликается сам тост (правило в App.vue)', () => {
    const source = readFileSync(resolve(__dirname, '../src/App.vue'), 'utf8')
    expect(source).toMatch(/\.p-toast\s*\{\s*pointer-events:\s*none/)
    expect(source).toMatch(/\.p-toast-message\s*\{\s*pointer-events:\s*auto/)
  })
})

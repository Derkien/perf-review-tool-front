import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ThemeToggle from '../src/components/ThemeToggle.vue'

/** Тема оформления (openspec: app-color-scheme-toggle): выбор, класс на <html>,
 *  следование теме системы и соседней вкладке; инлайн-скрипт index.html. */

const pages = import.meta.glob('../index.html', { query: '?raw', eager: true, import: 'default' }) as Record<string, string>
const html = pages['../index.html']!
const KEY = 'prtool:theme'
const root = () => document.documentElement

/** модуль темы, загруженный заново под заданное хранилище и тему системы */
async function loadTheme(stored: string | null, systemDark: boolean) {
  vi.resetModules()
  localStorage.clear()
  if (stored) localStorage.setItem(KEY, stored)
  let onSystem: ((e: { matches: boolean }) => void) | undefined
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: () => ({
      matches: systemDark, media: '', onchange: null, addListener() {}, removeListener() {},
      addEventListener: (_: string, l: (e: { matches: boolean }) => void) => { onSystem = l },
      removeEventListener() {}, dispatchEvent: () => false,
    }),
  })
  const mod = await import('../src/composables/useTheme')
  return { mod, fireSystem: (dark: boolean) => onSystem?.({ matches: dark }) }
}

beforeEach(() => {
  localStorage.clear()
  root().classList.remove('app-dark')
})

describe('useTheme', () => {
  it('без выбора — как в системе: тёмная тема ОС включает тёмную тему', async () => {
    const { mod } = await loadTheme(null, true)
    mod.startTheme()
    expect(mod.themeChoice.value).toBe('system')
    expect(root().classList.contains('app-dark')).toBe(true)
  })

  it('светлая тема ОС без выбора — светлая тема', async () => {
    const { mod } = await loadTheme(null, false)
    mod.startTheme()
    expect(root().classList.contains('app-dark')).toBe(false)
  })

  it('выбор старше темы системы и хранится в браузере', async () => {
    const dark = await loadTheme(null, false)
    dark.mod.setTheme('dark')
    expect(root().classList.contains('app-dark')).toBe(true)
    expect(localStorage.getItem(KEY)).toBe('dark')
    const light = await loadTheme('light', true)
    light.mod.startTheme()
    expect(root().classList.contains('app-dark')).toBe(false)
  })

  it('«как в системе» следит за сменой темы ОС', async () => {
    const { mod, fireSystem } = await loadTheme(null, false)
    mod.startTheme()
    fireSystem(true)
    expect(root().classList.contains('app-dark')).toBe(true)
    fireSystem(false)
    expect(root().classList.contains('app-dark')).toBe(false)
  })

  it('выбор в соседней вкладке подхватывается', async () => {
    const { mod } = await loadTheme(null, false)
    mod.startTheme()
    localStorage.setItem(KEY, 'dark')
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: 'dark' }))
    expect(mod.themeChoice.value).toBe('dark')
    expect(root().classList.contains('app-dark')).toBe(true)
  })

  it('недоступное хранилище не мешает сменить тему', async () => {
    const { mod } = await loadTheme(null, false)
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError')
    })
    mod.setTheme('dark')
    spy.mockRestore()
    expect(root().classList.contains('app-dark')).toBe(true)
  })
})

describe('инлайн-скрипт index.html — тема до сборки приложения', () => {
  const script = () => html.match(/<script>\s*([\s\S]*?)<\/script>/)![1]!

  async function run(stored: string | null, systemDark: boolean): Promise<boolean> {
    vi.resetModules()
    localStorage.clear()
    if (stored) localStorage.setItem(KEY, stored)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, writable: true,
      value: () => ({ matches: systemDark }),
    })
    // сценарий тот же, что в head страницы, — до подгрузки модуля приложения
    new Function(script())()
    return root().classList.contains('app-dark')
  }

  it('тот же ключ и та же логика, что у useTheme', async () => {
    expect(html).toContain("<script type=\"module\" src=\"/src/main.ts\">")
    expect(await run(null, true)).toBe(true)
    root().classList.remove('app-dark')
    expect(await run(null, false)).toBe(false)
    expect(await run('light', true)).toBe(false)
    expect(await run('dark', false)).toBe(true)
  })
})

describe('ThemeToggle', () => {
  const stubs = {
    Popover: {
      template: '<div v-if="open" class="popover-stub"><slot /></div>',
      props: { open: { type: Boolean, default: false } },
      data: () => ({ open: false }),
      methods: {
        toggle() { (this as unknown as { open: boolean }).open = !(this as unknown as { open: boolean }).open },
        hide() { (this as unknown as { open: boolean }).open = false },
      },
    },
    Listbox: {
      props: ['modelValue', 'options', 'optionLabel', 'optionValue'],
      emits: ['update:modelValue'],
      template: `<div data-testid="theme-options">
        <button v-for="o in options" :key="o.value" :data-testid="'theme-' + o.value"
                :aria-selected="String(o.value === modelValue)" @click="$emit('update:modelValue', o.value)">
          {{ o.label }}</button></div>`,
    },
  }

  it('кнопка открывает выбор из трёх вариантов; выбор меняет тему и хранится', async () => {
    const wrapper = mount(ThemeToggle, { global: { stubs } })
    expect(wrapper.find('[data-testid="theme-options"]').exists()).toBe(false)
    await wrapper.get('[data-testid="theme-toggle"]').trigger('click')
    const options = wrapper.get('[data-testid="theme-options"]')
    expect(options.text()).toContain('Светлая')
    expect(options.text()).toContain('Тёмная')
    expect(options.text()).toContain('Как в системе')
    // по умолчанию — «как в системе»: отмечен он
    expect(options.get('[data-testid="theme-system"]').attributes('aria-selected')).toBe('true')

    await options.get('[data-testid="theme-dark"]').trigger('click')
    expect(localStorage.getItem(KEY)).toBe('dark')
    expect(root().classList.contains('app-dark')).toBe(true)
    // панель закрылась
    expect(wrapper.find('[data-testid="theme-options"]').exists()).toBe(false)
    localStorage.removeItem(KEY)
    root().classList.remove('app-dark')
  })
})

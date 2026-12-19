/** Тема оформления (openspec: app-color-scheme-toggle): выбор «Светлая / Тёмная / Как в
 *  системе» хранится в браузере; действующая тема — класс `.app-dark` на <html> (по нему
 *  включаются тёмные токены PrimeVue и токены приложения из theme.css). Класс до сборки
 *  приложения ставит инлайн-скрипт в index.html — без вспышки чужой темы. */
import { computed, ref } from 'vue'

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_KEY = 'prtool:theme'

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system'
  } catch {
    return 'system'
  }
}

const query = window.matchMedia('(prefers-color-scheme: dark)')
export const themeChoice = ref<ThemeChoice>(readChoice())
const systemDark = ref(query.matches)

/** тема, которая реально действует: выбор или тема системы */
export const isDark = computed(() =>
  themeChoice.value === 'dark' || (themeChoice.value === 'system' && systemDark.value))

function applyTheme() {
  document.documentElement.classList.toggle('app-dark', isDark.value)
}

export function setTheme(choice: ThemeChoice) {
  themeChoice.value = choice
  try {
    localStorage.setItem(THEME_KEY, choice)
  } catch { /* хранилище недоступно (режим приватности) — тема действует до перезагрузки */ }
  applyTheme()
}

let started = false

/** подписки — один раз на приложение: тема системы и выбор в соседней вкладке */
export function startTheme() {
  if (started) return
  started = true
  applyTheme()
  query.addEventListener('change', (e) => {
    systemDark.value = e.matches
    applyTheme()
  })
  window.addEventListener('storage', (e) => {
    if (e.key !== THEME_KEY && e.key !== null) return
    themeChoice.value = readChoice()
    applyTheme()
  })
}

export const THEME_OPTIONS: { value: ThemeChoice; label: string; icon: string }[] = [
  { value: 'light', label: 'Светлая', icon: 'pi pi-sun' },
  { value: 'dark', label: 'Тёмная', icon: 'pi pi-moon' },
  { value: 'system', label: 'Как в системе', icon: 'pi pi-desktop' },
]

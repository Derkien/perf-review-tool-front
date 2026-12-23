import { createApp } from 'vue'

// Sentry (включается VITE_SENTRY_DSN; без DSN — выключен)
const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined
if (SENTRY_DSN) {
  import('@sentry/vue').then((Sentry) => {
    Sentry.init({
      dsn: SENTRY_DSN,
      integrations: [Sentry.browserTracingIntegration({ router: undefined })],
      tracesSampleRate: 0.2,
    })
  })
}

import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Tooltip from 'primevue/tooltip'
import ToastService from 'primevue/toastservice'
import 'primeicons/primeicons.css'
import './theme.css'

import App from './App.vue'
import { startTheme } from './composables/useTheme'
import { startTooltipTouch } from './composables/useTooltipTouch'
import router from './router'

const app = createApp(App)

// Никаких белых экранов: любая ошибка рендера видна на странице и в консоли
app.config.errorHandler = (err, _instance, info) => {
  console.error('[vue]', info, err)
  const anyErr = err as { isAxiosError?: boolean; isNetwork?: boolean; name?: string }
  // ошибка запроса уже в журнале: raise() (src/api/endpoints.ts) записала её с адресом
  // и кодом и показала тост (openspec: error-journal) — второй записи не нужно,
  // интерфейс она не роняет
  if (anyErr?.name === 'ApiError') return
  const isNetwork = !!anyErr?.isAxiosError || !!anyErr?.isNetwork
  // в сборке Vue вместо описания места ошибки приходит ссылка на справочник кодов —
  // в журнале остаётся код («runtime-m»), ссылка выбрасывается
  const where = info.replace(/^https:\/\/vuejs\.org\/error-reference\/#/, 'vue ')
  const message = err instanceof Error ? err.message : String(err)
  import('./api/errors').then(({ logError }) =>
    logError({
      kind: isNetwork ? 'api' : 'render',
      message: `${where}: ${message}`,
      url: (err as any)?.config?.url,
      status: (err as any)?.response?.status,
    }),
  )
  // сетевые ошибки не роняют интерфейс: их уже показали тостом из interceptor
  if (!isNetwork) showFatalError(`${where}: ${message}`)
}
window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandledrejection]', e.reason)
  // ошибка запроса уже в журнале и в тосте — см. errorHandler
  if (e.reason?.name === 'ApiError') return
  // сетевые/логические ошибки промисов — в журнал и тост, без белого экрана
  const reason = e.reason
  const message = reason?.response?.data?.detail
    ? (typeof reason.response.data.detail === 'string'
        ? reason.response.data.detail
        : JSON.stringify(reason.response.data.detail))
    : reason instanceof Error ? reason.message : String(reason)
  import('./api/errors').then(({ logError }) =>
    logError({ kind: 'unhandled', message, url: reason?.config?.url,
               status: reason?.response?.status }),
  )
  window.dispatchEvent(new CustomEvent('prtool:api-error', {
    detail: { message, url: reason?.config?.url },
  }))
})
window.addEventListener('error', (e) => {
  console.error('[window]', e.message)
})

function showFatalError(message: string) {
  let el = document.getElementById('fatal-error')
  if (!el) {
    el = document.createElement('div')
    el.id = 'fatal-error'
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;padding:24px;background:var(--t-danger-tint);' +
      'color:var(--t-danger-strong);font:14px/1.5 monospace;overflow:auto;white-space:pre-wrap'
    document.body.appendChild(el)
  }
  el.textContent = 'Ошибка приложения: ' + message
}

app.use(createPinia())
app.use(router)
startTheme()
app.directive('tooltip', Tooltip)
startTooltipTouch()
app.use(ToastService)
// тема оформления — класс .app-dark на <html> (openspec: app-color-scheme-toggle): по нему
// включаются тёмные токены PrimeVue и токены приложения. Дефолтный 'system' (медиазапрос темы
// ОС) не годится: палитра компонентов темнела вперемешку со светлыми стилями приложения
app.use(PrimeVue, { theme: { preset: Aura, options: { darkModeSelector: '.app-dark' } }, locale: {
  accept: 'Ок', reject: 'Отмена', choose: 'Выбрать', upload: 'Загрузить', cancel: 'Отмена',
  dayNames: ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'],
  dayNamesShort: ['вс','пн','вт','ср','чт','пт','сб'],
  dayNamesMin: ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'],
  monthNames: ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'],
  monthNamesShort: ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'],
  today: 'Сегодня', clear: 'Очистить', emptyMessage: 'Нет данных', searchMessage: 'Поиск',
} })
app.mount('#app')

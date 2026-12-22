import { defineStore } from 'pinia'
import { authApi } from '../api/endpoints'
import type { Me } from '../api/endpoints'

export const useAuth = defineStore('auth', {
  state: () => ({
    me: JSON.parse(localStorage.getItem('me') || 'null') as Me | null,
    authMode: '' as string,
  }),
  getters: {
    isAuthed: (s) => !!s.me,
    role: (s) => s.me?.role || '',
    /** Пермишены текущего пользователя (fixes5): меню/вкладки/кнопки — только по ним. */
    permissions: (s): string[] => s.me?.permissions || [],
    can(): (code: string) => boolean {
      return (code) => this.permissions.includes(code)
    },
    canAny(): (...codes: string[]) => boolean {
      return (...cs) => cs.some((c) => this.permissions.includes(c))
    },
  },
  actions: {
    async loadAuthMode() {
      if (!this.authMode) {
        this.authMode = (await authApi.config()).auth_mode
      }
      return this.authMode
    },
    async devLogin(email: string, role: string) {
      const token = await authApi.devToken(email, role)
      localStorage.setItem('token', token)
      await this.fetchMe()
    },
    async fetchMe() {
      try {
        const me = await authApi.me()
        this.me = me
        localStorage.setItem('me', JSON.stringify(me))
      } catch {
        this.logout()
      }
    },
    /** Пермишены ещё не загружены (старый localStorage) — подтянуть с сервера. */
    async ensurePermissions() {
      if (this.isAuthed && !Array.isArray(this.me?.permissions)) {
        await this.fetchMe()
      }
    },
    /** Свежие права без перелогина (приказ 22.12, order:92: «сняли роль - страницу
     *  чувак обновил, всё, хуяк, пропало, разлогинивать пользователя не хотелось бы»):
     *  меню, маршруты и can() перестраиваются на ответе сервера. Права живут в БД
     *  (dev/keycloak: resolve_permissions по ролям), поэтому перечитывание me их
     *  подхватывает — формат токена не меняется. В отличие от fetchMe сбои сети
     *  сессию не рвут: разлогинивает только 401, его дропает клиент (client.ts). */
    async refreshMe() {
      if (!this.isAuthed) return
      try {
        const me = await authApi.me()
        this.me = me
        localStorage.setItem('me', JSON.stringify(me))
      } catch { /* сеть/сервер — ждём следующего повода перечитать */ }
    },
    logout() {
      localStorage.removeItem('token')
      localStorage.removeItem('me')
      this.me = null
    },
  },
})

let sessionWatchReady = false
/** Слушатели «пользователь вернулся в вкладку» — снятая или выданная роль подхватывается
 *  без перелогина и без ручного обновления страницы. Идемпотентно; ставит их точка
 *  входа (App.vue). Токен не отзывается и не меняется. */
export function installSessionWatch() {
  if (sessionWatchReady) return
  sessionWatchReady = true
  const refresh = () => { void useAuth().refreshMe() }
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh()
  })
}

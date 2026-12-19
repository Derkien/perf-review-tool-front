/** Названия целей запуска сессии — из API (GET /competencies/session-goals):
 *  единственный источник для интерфейсов (change competency-wave-followups, design
 *  реш. 6) — интерфейсы не хранят свой словарь: новая или переименованная цель
 *  показывается без правки интерфейса. Один запрос на визит; пока словарь не
 *  загружен и при ошибке (её уже показал endpoints) подписи — кодами цели. */
import { ref } from 'vue'
import { competenciesApi, type SessionGoal } from '../api/endpoints'

const goals = ref<SessionGoal[]>([])
const loaded = ref(false)
let pending: Promise<void> | null = null

export function useSessionGoals() {
  /** загрузить, если ещё не загружен; параллельные вызовы ждут один запрос */
  function ensure(): Promise<void> {
    if (!pending) {
      pending = (async () => {
        try {
          goals.value = await competenciesApi.sessionGoals()
          loaded.value = true
        } catch {
          goals.value = [] // raise уже показал ошибку: подписи остаются кодами до повторной попытки
        }
      })().finally(() => { pending = null })
    }
    return pending
  }
  /** название цели; неизвестная или ещё не загруженная — кодом */
  const goalLabel = (code: string | null | undefined): string =>
    goals.value.find((g) => g.code === code)?.label || code || ''
  return { goals, loaded, ensure, goalLabel }
}

/** тестам: сбросить словарь — модульное состояние живёт между тестами файла */
export function _resetSessionGoals(): void {
  goals.value = []
  loaded.value = false
  pending = null
}

/** Каталог стейт-машин — один запрос на визит: разделы «Схемы переходов» и
 *  «Журнал переходов» и окно переходов сущности читают отсюда машины и подписи.
 *  Машины объявлены кодом — внутри визита каталог не перечитывается, кроме одного:
 *  состояние гейтов переходов зависит от настроек, после их смены каталог устаревает
 *  (invalidate) и перечитывается при следующем входе в раздел — на экране пока прежний. */
import { ref } from 'vue'
import { statesApi, type StateMachine } from '../api/endpoints'

const types = ref<StateMachine[]>([])
const loaded = ref(false)
const failed = ref(false)
const stale = ref(false)
let pending: Promise<void> | null = null

export function useMachinesCatalog() {
  /** загрузить, если ещё не загружен или устарел; параллельные вызовы ждут один запрос */
  async function ensure(): Promise<void> {
    if (loaded.value && !stale.value) return
    failed.value = false
    pending ??= statesApi.catalog()
      .then((c) => { types.value = c.types; loaded.value = true; stale.value = false })
      .catch(() => { failed.value = true })
      .finally(() => { pending = null })
    await pending
  }
  /** каталог устарел (сменены гейты): следующий вход в раздел перечитает его */
  function invalidate(): void { stale.value = true }
  return { types, loaded, failed, ensure, invalidate }
}

/** тестам: сбросить кэш каталога — модульное состояние живёт между тестами файла */
export function _resetMachinesCatalog(): void {
  types.value = []
  loaded.value = false
  failed.value = false
  stale.value = false
}

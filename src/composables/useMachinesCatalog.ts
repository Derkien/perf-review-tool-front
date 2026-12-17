/** Каталог стейт-машин — один запрос на визит: разделы «Схемы переходов» и
 *  «Журнал переходов» и окно переходов сущности читают отсюда машины и подписи.
 *  Каталог объявлен кодом — внутри визита не перечитывается (как прежде в разделе). */
import { ref } from 'vue'
import { statesApi, type StateMachine } from '../api/endpoints'

const types = ref<StateMachine[]>([])
const loaded = ref(false)
const failed = ref(false)
let pending: Promise<void> | null = null

export function useMachinesCatalog() {
  /** загрузить, если ещё не загружен; параллельные вызовы ждут один запрос */
  async function ensure(): Promise<void> {
    if (loaded.value) return
    failed.value = false
    pending ??= statesApi.catalog()
      .then((c) => { types.value = c.types; loaded.value = true })
      .catch(() => { failed.value = true })
      .finally(() => { pending = null })
    await pending
  }
  return { types, loaded, failed, ensure }
}

/** тестам: сбросить кэш каталога — модульное состояние живёт между тестами файла */
export function _resetMachinesCatalog(): void {
  types.value = []
  loaded.value = false
  failed.value = false
}

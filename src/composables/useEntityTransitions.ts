/** Окно переходов сущности (заказчик 17.12: ссылка «Переходы» не уводит из работы —
 *  история открывается окном поверх страницы, закрыл — там же, где был).
 *  Синглтон: состояние модульное, экземпляр окна один — EntityTransitionsDialog
 *  в AppLayout (по образцу useAppConfirm). */
import { ref } from 'vue'

export type EntityTransitionsRequest = { entityType: string; entityId: number }

const state = ref<EntityTransitionsRequest | null>(null)

function open(req: EntityTransitionsRequest): void { state.value = req }

export function useEntityTransitions() {
  return { state, open }
}

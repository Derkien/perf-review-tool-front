/** Модальные подтверждения действий (fixes9): вместо window.prompt/confirm/alert.
 *  ask() возвращает Promise: строка-значение/выбранный вариант при ОК, null при отмене.
 *  Синглтон-состояние монтируется компонентом AppConfirmDialog в AppLayout. */
import { ref } from 'vue'

export type ConfirmChoice = { label: string; value: string }

/** запись списка в модалке: текст или переход к объекту системы (адрес — как у ссылки) */
export type ConfirmDetail = { label: string; to?: string }
/** список в модалке (change competency-assessor-reconfirmation): до пяти записей;
 *  больше — пять и ссылка «Посмотреть все (N)» на полный отфильтрованный список */
export type ConfirmDetails = { label?: string; items: ConfirmDetail[]; allTo?: string }

export type ConfirmOptions = {
  header: string
  message?: string
  /** однострочный инпут (например, причина действия; может быть необязательным) */
  inputLabel?: string
  inputPlaceholder?: string
  /** начальное значение инпута (например, текущее имя при переименовании) */
  inputValue?: string
  /** выбор варианта (радио-кнопками) вместо инпута */
  choices?: ConfirmChoice[]
  /** списки объектов действия со ссылками — до пяти записей каждый */
  details?: ConfirmDetails[]
  okLabel?: string
  danger?: boolean
}

export type ConfirmState = ConfirmOptions & { resolve: (v: string | null) => void }

const state = ref<ConfirmState | null>(null)
/** Очередь: второй ask() ждёт закрытия первого (синглтон не перезаписывается). */
const queue: Array<() => void> = []

/** Открыть модалку подтверждения. null = отмена, иначе — значение инпута/выбора. */
function ask(options: ConfirmOptions): Promise<string | null> {
  return new Promise((resolve) => {
    if (state.value !== null) {
      queue.push(() => { state.value = { ...options, resolve } })
      return
    }
    state.value = { ...options, resolve }
  })
}

/** Освободить слот и показать следующего в очереди (если есть). */
function _release(): void {
  state.value = null
  queue.shift()?.()
}
export { _release }

export function useAppConfirm() {
  return { state, ask }
}

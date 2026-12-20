import { onBeforeUnmount, ref } from 'vue'
import { useRoute } from 'vue-router'

/**
 * Подпись текущей страницы для последней крошки (openspec ui-rules-guard «Хлебные
 * крошки — на каждой странице»): карточка сущности или мастер называет себя, крошки
 * показывают «Perf Review › раздел › <подпись>». Подпись хранится вместе с адресом,
 * для которого названа, и читается только для этого адреса: панели разделов админки
 * не размонтируются (KeepAlive), и подпись закрытой карточки иначе перепечаталась бы
 * на чужую страницу. Страница называет себя снова, когда адрес меняется (другой id по
 * тому же маршруту) и после загрузки данных; при размонтировании подпись снимается.
 */
export const pageLabel = ref<{ path: string; label: string } | null>(null)

/** подпись, названная для этого адреса; для чужого — null (крошка «Карточка») */
export function labelFor(path: string): string | null {
  const current = pageLabel.value
  return current && current.path === path ? current.label : null
}

export function usePageLabel() {
  const route = useRoute()
  let registered = false
  onBeforeUnmount(() => {
    if (registered) pageLabel.value = null
  })
  return {
    /** назвать страницу; после загрузки данных вызвать снова с точным названием */
    set(value: string) {
      pageLabel.value = { path: route.path, label: value }
      registered = true
    },
    /** снять подпись (страница живёт, но сущность закрыта — выбор справочника и т.п.) */
    clear() {
      pageLabel.value = null
      registered = false
    },
  }
}

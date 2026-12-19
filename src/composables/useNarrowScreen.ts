import { onBeforeUnmount, onMounted, ref } from 'vue'

/** Узкий экран (openspec: adaptive-layout) — один breakpoint 800 px для каркаса,
 *  матрицы прав и таблиц: меню панелью, колонка действий не прибита, лишнее скрыто. */
export function useNarrowScreen() {
  const mq = window.matchMedia('(max-width: 800px)')
  const narrow = ref(mq.matches)
  const apply = (e: MediaQueryList | MediaQueryListEvent) => { narrow.value = e.matches }
  onMounted(() => mq.addEventListener('change', apply))
  onBeforeUnmount(() => mq.removeEventListener('change', apply))
  return narrow
}

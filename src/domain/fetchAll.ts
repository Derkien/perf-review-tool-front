/**
 * Все страницы ленивого списка одним массивом: «Скачать таблицу» обязано выгружать
 * весь отфильтрованный список, а не только текущую страницу (ui-rules-guard).
 * Страница за страницей, пока сервер не отдаст всё; pageSize — тот же, что грузит
 * таблица (кап страницы на сервере).
 */
export async function fetchAll<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; total: number }>,
  pageSize: number,
): Promise<T[]> {
  const first = await fetchPage(1)
  const out = [...first.items]
  for (let page = 2; page <= Math.ceil(first.total / pageSize); page++) {
    out.push(...(await fetchPage(page)).items)
  }
  return out
}

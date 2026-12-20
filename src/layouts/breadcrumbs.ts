import { SECTION_LABELS, adminSectionOf } from './adminMenu'
import { sectionForPath } from './routeTitles'
import { importTypeLabel } from '../domain/importTypes'

export type Crumb = { label: string; to?: string }

/**
 * Стартовая страница пользователя (дашборд или «Моё ревью») — адрес первой крошки
 * «Perf Review» и редирект после логина; один источник с роутером.
 */
export function homeForAuth(can: (code: string) => boolean): string {
  return can('ROLE_R_DASHBOARD') ? '/dashboard' : '/my-review'
}

/**
 * Тропа страницы по адресу (openspec ui-rules-guard «Хлебные крошки — на каждой
 * странице»; NN/g «Breadcrumbs»: крошки — иерархия раздела, не история браузера).
 * Таблицы разделов — routeTitles (вне админки) и SECTION_LABELS (админка). Страница
 * сущности — третий сегмент адреса в админке (/admin/positions/12, мастер — …/new)
 * или страница внутри раздела вне его (/staff/17): подпись сущности называет сама
 * страница (usePageLabel) — нет подписи, «Карточка». Первая крошка всегда ведёт на
 * стартовую страницу пользователя; своей стартовой странице тропа не нужна — это
 * решает каркас.
 */
export function trailFor(path: string, home: string, pageLabel: string | null): Crumb[] {
  const root: Crumb = { label: 'Perf Review', to: home }
  const admin = adminSectionOf(path)
  if (admin) {
    const base = `/admin/${admin}`
    const trail: Crumb[] = [root, { label: SECTION_LABELS[admin] ?? 'Админ', to: base }]
    return path.length > base.length ? [...trail, { label: pageLabel ?? 'Карточка' }] : trail
  }
  const section = sectionForPath(path)
  if (!section) return [root]
  // страница пакета импорта (/imports/<тип>/<id>) — на крошку глубже страницы направления:
  // «Perf Review › Импорт данных › <направление> › Черновик #N» (направление — по типу)
  const batch = path.match(/^\/imports\/([^/]+)\/[^/]+$/)
  if (batch) {
    const direction = importTypeLabel(batch[1]!)
    return [root, { label: section.title, to: section.base }, { label: direction, to: section.base + `/${batch[1]}` },
      { label: pageLabel ?? 'Карточка' }]
  }
  const trail: Crumb[] = [root, { label: section.title, to: section.base }]
  return path.length > section.base.length ? [...trail, { label: pageLabel ?? 'Карточка' }] : trail
}

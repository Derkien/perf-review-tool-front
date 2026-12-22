import { SECTION_LABELS, adminSectionOf } from './adminMenu'
import { sectionForPath } from './routeTitles'
import { visibleGroups } from './mainMenu'

export type Crumb = { label: string; to?: string }

/** адреса пунктов полного меню: крошка-ссылка ведёт только на них (Н6/G14). Разделы
 *  вне меню — /my-review (Н9), /notifications и /errors (приказ 22.12, order:9–11:
 *  «вот эти два слева в меню не надо»; страницы — по колокольчику, счётчику ошибок
 *  и адресу) — крошкой называются, но без ссылки */
const MENU_ADDRESSES = new Set(visibleGroups(() => true).flatMap((g) => g.items.map((i) => i.to)))

/**
 * Стартовая страница пользователя (дашборд или «Оценки») — адрес первой крошки
 * «Perf Review» и редирект после логина; один источник с роутером. Без права на
 * дашборд — хаб заданий «Оценки»: доступен всем вошедшим (Н9: «Моё ревью» — не
 * пункт меню, форма — часть процесса ревью, вход заданием из хаба).
 */
export function homeForAuth(can: (code: string) => boolean): string {
  return can('ROLE_R_DASHBOARD') ? '/dashboard' : '/assessments'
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
  // страница пакета импорта (/imports/<тип>/<id>) — как страница сущности: «Perf Review ›
  // Импорт данных › <пакет>» (change ui-rules-guard): «Раздел» крошки — пункт меню,
  // всё глубже — подпись страницы без ссылки
  const trail: Crumb[] = [root, { label: section.title,
    to: MENU_ADDRESSES.has(section.base) ? section.base : undefined }]
  return path.length > section.base.length ? [...trail, { label: pageLabel ?? 'Карточка' }] : trail
}

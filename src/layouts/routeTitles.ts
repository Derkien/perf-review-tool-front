/**
 * Названия основных разделов по адресу — один источник для заголовка вкладки браузера
 * и тропы крошек (breadcrumbs.ts). Разделы — единое меню системы (mainMenu);
 * карточки сущностей (сотрудник, калибровка) маппятся на свой раздел. Неизвестный
 * адрес — null. Подписи «назад» убраны вместе с админ-зоной: возврат — крошкой-родителя
 * (change ui-rules-guard, Н1–Н3).
 */
const SECTIONS: { base: string; title: string }[] = [
  { base: '/dashboard', title: 'Дашборд цикла' },
  { base: '/staff', title: 'Сотрудники' },
  { base: '/my-review', title: 'Моё ревью' },
  { base: '/assessments', title: 'Оценки' },
  { base: '/questionnaires', title: 'Анкеты ассесментов' },
  { base: '/self-reviews', title: 'Анкеты цикла' },
  // история сессии ассесмента (/sessions/6): раздел-родитель крошки — реестр
  // «Ассесмент-сессии», страницу называет сама view (change session-history)
  { base: '/sessions', title: 'Ассесмент-сессии' },
  { base: '/calibration', title: 'Калибровки' },
  { base: '/decisions', title: 'Решения и бюджет' },
  { base: '/nominations', title: 'Номинации' },
  { base: '/imports', title: 'Импорт данных' },
  { base: '/notifications', title: 'Уведомления' },
  { base: '/errors', title: 'Журнал ошибок' },
  { base: '/my-rights', title: 'Мои права' },
  // FAQ (change faq): мини-гайды, статья — /faq/<id>, страница называет себя (usePageLabel)
  { base: '/faq', title: 'FAQ' },
]

/** адрес — сам раздел или страница внутри него (не другой раздел с тем же началом) */
const under = (path: string, base: string) =>
  path === base || path.startsWith(`${base}/`)

const find = (path: string) => SECTIONS.find((s) => under(path, s.base))

export function titleForPath(path: string): string | null {
  return find(path)?.title ?? null
}

/** раздел по адресу: база и название — тропа крошек (breadcrumbs.ts) */
export function sectionForPath(path: string): { base: string; title: string } | null {
  const s = find(path)
  return s ? { base: s.base, title: s.title } : null
}

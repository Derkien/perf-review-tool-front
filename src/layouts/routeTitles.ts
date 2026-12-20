/**
 * Названия основных разделов по адресу — один источник для подписей возврата
 * («назад» называет место, куда ведёт — openspec ui-rules-guard) и document.title.
 * Разделы — mainMenu и роутер; карточки сущностей (сотрудник, калибровка) маппятся
 * на свой раздел. Админка подписывается разделами админки (SECTION_LABELS,
 * adminMenu) — здесь только маршруты вне её. Неизвестный адрес — null.
 */
const SECTIONS: { base: string; title: string; back: string | null }[] = [
  { base: '/dashboard', title: 'Дашборд цикла', back: 'На дашборд' },
  { base: '/staff', title: 'Сотрудники', back: 'К сотрудникам' },
  { base: '/my-review', title: 'Моё ревью', back: 'К моему ревью' },
  { base: '/assessments', title: 'Оценки', back: 'К оценкам' },
  { base: '/questionnaires', title: 'Анкеты ассесментов', back: 'К анкетам ассесментов' },
  { base: '/calibration', title: 'Калибровки', back: 'К калибровкам' },
  { base: '/decisions', title: 'Решения и бюджет', back: 'К решениям и бюджету' },
  { base: '/nominations', title: 'Номинации', back: 'К номинациям' },
  { base: '/imports', title: 'Импорт данных', back: 'К импорту данных' },
  { base: '/notifications', title: 'Уведомления', back: 'К уведомлениям' },
  { base: '/errors', title: 'Журнал ошибок', back: 'К журналу ошибок' },
]

/** адрес — сам раздел или страница внутри него (не другой раздел с тем же началом) */
const under = (path: string, base: string) =>
  path === base || path.startsWith(`${base}/`)

const find = (path: string) => SECTIONS.find((s) => under(path, s.base))

export function titleForPath(path: string): string | null {
  return find(path)?.title ?? null
}

export function backLabelForPath(path: string): string | null {
  return find(path)?.back ?? null
}

/** раздел по адресу: база и название — тропа крошек (breadcrumbs.ts) */
export function sectionForPath(path: string): { base: string; title: string } | null {
  const s = find(path)
  return s ? { base: s.base, title: s.title } : null
}

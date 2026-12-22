import type { StateMachine } from '../api/endpoints'

/**
 * Раздел FAQ (change faq, приказ 22.12 order:87): статьи — структурированные данные,
 * рендер компонентами (новые markdown/mermaid-библиотеки запрещены). Гвард L10
 * (tests/helpers/ui-lint-rules.ts) проверяет, что факты бьются с функционалом:
 * у каждой статьи есть источник-спека, дата и резолвящиеся роутером ссылки.
 */

/** роли системы (dev-вход и профили) — адресаты метки аудитории */
export type FaqRole = 'admin' | 'cto' | 'line-manager' | 'functional-manager' | 'employee'

/** ссылка на раздел системы: адрес строит роутер (Н5) */
export interface FaqLink {
  label: string
  to: string
}

/**
 * Блоки статьи. «Утверждение со ссылкой на раздел» — шаг с link (п.2 приказа:
 * каждое утверждение статьи — со ссылкой на раздел, где это видно).
 */
export type FaqBlock =
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'steps'; items: { text: string; link?: FaqLink }[] }
  | { kind: 'machine' }

export interface FaqArticle {
  /** адрес статьи — /faq/<id> */
  id: string
  title: string
  /** короткое описание в списке */
  summary: string
  /** дата актуальности фактов (гвард L10: обязательна) */
  updated: string
  /** кому адресована; нет метки — всем вошедшим (Ф2: в списке только адресованное) */
  audience?: FaqRole[]
  /** источник фактов — путь к спеке/доке от корня рабочей папки (гвард L10: существует) */
  spec: string
  /** разделы системы, где видно сказанное (order:87: «ссылки на разделы должны быть») */
  links: FaqLink[]
  blocks: FaqBlock[]
  /** данные схемы-гайда (К6): формат StateMachine, рисует StateMachineDiagram */
  machine?: StateMachine
}

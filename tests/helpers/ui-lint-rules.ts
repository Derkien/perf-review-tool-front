import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { DEV_ROLES } from '../../src/router/deepLink'
import type { FaqArticle } from '../../src/faq/types'

/**
 * Статические гварды правил интерфейса (реестр правил — docs/standards/UI-RULES.md в корне
 * рабочей папки): читают исходники и падают на нарушении. Идентификаторы L1, L2, L4…L7 реестр
 * указывает в колонке «Гвард»; реестр сверяет tests/ui-rules-registry.spec.ts (L3).
 */

export const FRONT_ROOT = resolve(__dirname, '../..')
export const REGISTRY = resolve(FRONT_ROOT, '../docs/standards/UI-RULES.md')
export const DOCS_ROOT = resolve(FRONT_ROOT, '../docs')
export const HANDOFF = join(DOCS_ROOT, 'SESSION-HANDOFF.md')

export interface LintOffence { file: string; detail: string }
export interface LintRule { id: string; title: string; run: () => LintOffence[] | Promise<LintOffence[]> }

const read = (file: string): string => readFileSync(file, 'utf8')
const rel = (file: string): string => relative(FRONT_ROOT, file)

function sourceFiles(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? sourceFiles(full, exts) : exts.some((e) => name.endsWith(e)) ? [full] : []
  })
}
const vueFiles = (): string[] => sourceFiles(join(FRONT_ROOT, 'src'), ['.vue'])

/** конец открывающего тега: первый «>» вне кавычек (в атрибутах бывают «=>» и сравнения) */
function tagEnd(src: string, start: number): number {
  let quote: string | null = null
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (quote) { if (ch === quote) quote = null } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '>') return i
  }
  return -1
}

interface AppTableTag { attrs: string; body: string }

/** все <AppTable> в тексте компонента: атрибуты открывающего тега и тело до </AppTable> */
export function appTablesIn(src: string): AppTableTag[] {
  const out: AppTableTag[] = []
  const re = /<AppTable\b/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const end = tagEnd(src, m.index)
    if (end < 0) continue
    const attrs = src.slice(m.index + '<AppTable'.length, end)
    if (attrs.trimEnd().endsWith('/')) { out.push({ attrs, body: '' }); continue }
    const close = src.indexOf('</AppTable>', end)
    out.push({ attrs, body: close < 0 ? '' : src.slice(end, close) })
  }
  return out
}
const appTables = (file: string): AppTableTag[] => appTablesIn(read(file))

/** причина из filters-exempt="…" / :filters-exempt="'…'" */
export function exemptReason(attrs: string): string | null {
  const m = /(?<![\w-])(?::)?filters-exempt\s*=\s*"([^"]*)"/.exec(attrs)
  return m ? m[1].replace(/^['"]|['"]$/g, '').trim() : null
}

const APP_TABLE = 'src/components/AppTable.vue'

/** имена функций endpoints.ts, зовущих прерывающее действие (Ф6): путь содержит
 *  cancel/annul/revoke/skip/force-close//close/exclude — плюс явный список брифа
 *  (путь собирается кодом: ternary в decide, DELETE в deleteSession, масса в bulk) */
export function interruptNamesIn(endpointsSrc: string): string[] {
  const INTERRUPT_PATH_RE = /cancel|annul|revoke|skip|force-close|\/close|exclude/
  const EXPLICIT = ['decide', 'deleteSession', 'coverageExclude', 'reopenSelfReview', 'bulk']
  const names = new Set<string>()
  for (const m of endpointsSrc.matchAll(/async (\w+)\(/g)) {
    const name = m[1]!
    const bodyStart = m.index! + m[0].length
    const next = endpointsSrc.indexOf('async ', bodyStart)
    const body = endpointsSrc.slice(bodyStart, next < 0 ? endpointsSrc.length : next)
    const path = /'\/[^']*'/.exec(body)?.[0] ?? ''
    if (INTERRUPT_PATH_RE.test(path) || EXPLICIT.includes(name)) names.add(name)
  }
  return [...names]
}

/** файл зовёт прерывание без окна причины? — деталь нарушения или null */
export function interruptCallerOffence(relPath: string, code: string, names: string[]): string | null {
  const called = names.filter((n) => new RegExp(`\\.${n}\\(`).test(code))
  if (!called.length) return null
  if (/ReasonDialog|AnnulSessionDialog/.test(code)) return null
  if (/ui-exempt Ф6:/.test(code)) return null
  return `${relPath}: вызывает прерывание (${called.join(', ')}) без окна причины — ReasonDialog/AnnulSessionDialog или пометка «<!-- ui-exempt Ф6: причина -->»`
}

export const LINT_RULES: LintRule[] = [
  {
    id: 'L1',
    title: 'таблица без блока фильтров — только с объявленной причиной (filters-exempt)',
    run: () => vueFiles().flatMap((file) => appTables(file).flatMap((t, i) => {
      const has = /#filters|#quick/.test(t.body)
      const reason = exemptReason(t.attrs)
      const at = `${rel(file)} · таблица ${i + 1}`
      if (!has) {
        if (reason === null) return [{ file, detail: `${at}: нет ни #filters/#quick, ни filters-exempt — фильтры по матрице 02-TABLES или причина` }]
        if (reason.length < 8) return [{ file, detail: `${at}: filters-exempt без содержательной причины («${reason}»)` }]
      }
      if (has && reason !== null) return [{ file, detail: `${at}: устаревшее исключение — фильтры есть, снимите filters-exempt` }]
      return []
    })),
  },
  {
    id: 'L2',
    title: 'таблица — только AppTable: DataTable вне обёртки запрещён, своя <table> — с пометкой ui-exempt L2',
    run: () => vueFiles().filter((f) => rel(f) !== APP_TABLE).flatMap((file) => {
      const src = read(file)
      const out: LintOffence[] = []
      if (/<DataTable\b/.test(src)) out.push({ file, detail: `${rel(file)}: DataTable вне AppTable` })
      if (/<table\b/.test(src) && !/ui-exempt L2:/.test(src)) out.push({ file, detail: `${rel(file)}: своя <table> без пометки «<!-- ui-exempt L2: причина -->»` })
      return out
    }),
  },
  {
    id: 'L4',
    title: 'мастер: кнопка «Готово» — не на шаге мастера (кнопки называют цель)',
    run: () => vueFiles().filter((f) => /Wizard\.vue$/.test(f) || /<Stepper\b/.test(read(f))).flatMap((file) =>
      (read(file).match(/label="Готово"/g) ?? []).map(() => ({ file, detail: `${rel(file)}: label="Готово" в мастере` }))),
  },
  {
    id: 'L5',
    title: 'подтверждения — только модалкой: alert / confirm / prompt в исходниках запрещены',
    run: () => sourceFiles(join(FRONT_ROOT, 'src'), ['.ts', '.vue']).flatMap((file) => {
      const src = read(file)
      const hit = /(^|[^\w.])(alert|confirm|prompt)\(/m.exec(src)
      return hit ? [{ file, detail: `${rel(file)}: вызов ${hit[2]}( — используйте useAppConfirm` }] : []
    }),
  },
  {
    id: 'L6',
    title: 'внутренние ссылки — через роутер: <a href="/…"> и <a :href="`/…`"> строкой запрещены (hash-режим)',
    run: () => vueFiles().flatMap((file) => {
      const src = read(file)
      const out: LintOffence[] = []
      // адрес, собранный строкой с ведущим «/», в hash-режиме делает полную перезагрузку без hash —
      // заказчик 20.12: «ни одна из ссылок не открывает карточку сотрудника, ссылки биты»
      const re = /<a\b/g
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const end = tagEnd(src, m.index)
        if (end < 0) continue
        const href = /:?href\s*=\s*"([^"]*)"/.exec(src.slice(m.index + 2, end))?.[1] ?? ''
        if (href.startsWith('/') || /^['`]\//.test(href)) {
          out.push({ file, detail: `${rel(file)}: <a href="${href}"> — внутренняя ссылка строкой; используйте RouterLink / router.resolve` })
        }
      }
      return out
    }),
  },
  {
    id: 'L7',
    title: 'импорт: термин — «тип импорта»; «направление» в видимом тексте интерфейса импорта запрещено',
    run: () => vueFiles()
      .concat(sourceFiles(join(FRONT_ROOT, 'src/domain'), ['.ts']))
      .filter((f) => /\/(Import\w*|Hr\w*|SchemaUpload)\.vue$|\/domain\/import\w*\.ts$/.test(rel(f)))
      .flatMap((file) => {
        const hit = importTermOffence(read(file))
        return hit === null ? [] : [{ file, detail: `${rel(file)}: ${hit}` }]
      }),
  },
  {
    id: 'L8',
    title: 'приёмка — диплинками с ролью: хендофф ведёт на гайд, в гайде ссылки «зайди под ⟨роль⟩ → раздел», разделы существуют',
    run: async () => {
      const handoff = read(HANDOFF)
      const guide = acceptanceGuide(handoff)
      if (!guide) {
        return [{ file: HANDOFF, detail: 'SESSION-HANDOFF.md: нет ссылки на действующий гайд приёмки (acceptance/YYYY-MM-DD-<тема>.md) — без гайда с диплинками работа не сделана (П6)' }]
      }
      const name = relative(DOCS_ROOT, guide)
      if (!existsSync(guide)) return [{ file: HANDOFF, detail: `SESSION-HANDOFF.md: гайд ${name} не существует` }]
      const deep = deepLinksIn(read(guide))
      if (deep.length < 3) {
        return [{ file: guide, detail: `${name}: диплинков с ролью — ${deep.length}, нужно не меньше 3: гайд пишется ссылками «зайди под ⟨роль⟩ → раздел» (формат — docs/ACCEPTANCE-DEEP-LINKS.md)` }]
      }
      const { default: router } = await import('../../src/router')
      return deep.flatMap((link) => {
        const { route, problem } = deepLinkProblem(link)
        if (problem) return [{ file: guide, detail: `${name}: ${link} — ${problem}` }]
        const resolved = router.resolve(route)
        return resolved.matched.length > 0 ? [] : [{ file: guide, detail: `${name}: ${link} — раздела «${route}» нет в роутере` }]
      })
    },
  },
  {
    id: 'L9',
    title: 'прерывание — с причиной (Ф6): файл, зовущий отменяющее действие из endpoints, обязан показывать ReasonDialog/AnnulSessionDialog (или пометку ui-exempt Ф6)',
    run: () => {
      const names = interruptNamesIn(read(join(FRONT_ROOT, 'src/api/endpoints.ts')))
      return sourceFiles(join(FRONT_ROOT, 'src'), ['.ts', '.vue'])
        .filter((f) => rel(f) !== 'src/api/endpoints.ts')
        // сами окна причины — не вызыватели: их имя в их тексте не встречается
        .filter((f) => !/ReasonDialog\.vue$|AnnulSessionDialog\.vue$/.test(f))
        .flatMap((file) => {
          const offence = interruptCallerOffence(rel(file), read(file), names)
          return offence ? [{ file, detail: offence }] : []
        })
    },
  },
  {
    id: 'L10',
    title: 'база знаний бьётся с функционалом: у статьи FAQ есть источник-спека, дата и резолвящиеся ссылки (П9)',
    run: async () => {
      const { FAQ_ARTICLES } = await import('../../src/faq/articles')
      return faqOffences(FAQ_ARTICLES)
    },
  },
]

/** видимый текст без комментариев: термин ищем только в том, что читает пользователь
 *  (цитаты заказчика и пояснения в комментариях содержат старое слово законно) */
export function stripComments(src: string): string {
  return src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** заказчик 21.12: «Непонятная формулировка пакетом направления. Не пакетом направления, а тип или
 *  вид импорта» — «направление» в видимом тексте импорта (в домене должностей «направление» —
 *  другое понятие, туда линт не смотрит) */
export function importTermOffence(src: string): string | null {
  const line = stripComments(src).split('\n').findIndex((l) => /направлен/i.test(l))
  return line < 0 ? null : `строка ${line + 1}: «направление» в видимом тексте — термин заказчика «тип импорта»`
}

/** гайд приёмки, на который ссылается хендофф (первая ссылка вида acceptance/<файл>.md) */
export function acceptanceGuide(handoffText: string): string | null {
  const m = /acceptance\/(\d{4}-\d{2}-\d{2}[\w-]*\.md)/.exec(handoffText)
  return m ? join(DOCS_ROOT, 'acceptance', m[1]!) : null
}

/** диплинки приёмки из текста гайда: ссылки на стенд с параметром as= (вход под ролью);
 *  форму не навязывает — голая ссылка, [текст](ссылка) и автоссылка <ссылка> читаются одинаково */
export function deepLinksIn(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^)\s<>]+\/#\/[^)\s<>]+/g)].map((m) => m[0]).filter((l) => /[?&]as=/.test(l))
}

/** разбор диплинка `http://…/#/<путь>?as=<email>&role=<роль>[&redirect=<раздел>]`:
 *  раздел, который откроется, и ошибка формата (null — формат верный).
 *  Формат — docs/ACCEPTANCE-DEEP-LINKS.md; правила входа — src/router/deepLink.ts */
export function deepLinkProblem(link: string): { route: string; problem: string | null } {
  const hash = new URL(link).hash.replace(/^#/, '')
  const at = hash.indexOf('?')
  const path = at < 0 ? hash : hash.slice(0, at)
  const query = new URLSearchParams(at < 0 ? '' : hash.slice(at + 1))
  const email = (query.get('as') ?? '').trim().toLowerCase()
  const role = query.get('role') ?? 'employee'
  const problem = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? `почта «${email}» — не email`
    : !(DEV_ROLES as readonly string[]).includes(role) ? `роль «${role}» — не из списка: ${DEV_ROLES.join(', ')}`
    : null
  if (problem) return { route: path, problem }
  if (path === '/login') {
    const redirect = query.get('redirect') ?? ''
    return redirect.startsWith('/') ? { route: redirect, problem: null }
      : { route: path, problem: 'для /login нужен redirect=/<раздел>' }
  }
  return { route: path, problem: null }
}

/** корень рабочей папки: пути spec у статей FAQ — от него (openspec/, docs/) */
export const SPEC_ROOT = resolve(FRONT_ROOT, '..')

/** конец сегодняшнего дня (локального): дата статьи «сегодня» ещё законна */
const endOfToday = (): number => {
  const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime()
}

/**
 * Разбор статей FAQ (правило П9, заказчик 22.12 order:87: «следи за фактами, которые
 * туда кладем, чтобы они бились с функционалом системы… ну и там ссылки на разделы
 * должны быть»): у каждой статьи источник-спека (файл существует), дата актуальности
 * и адреса разделов, резолвящиеся роутером (приём как в L8). Ссылки — и перечень
 * статьи (links), и ссылка «где видно» у каждого шага.
 */
export async function faqOffences(articles: readonly FaqArticle[]): Promise<LintOffence[]> {
  const { default: router } = await import('../../src/router')
  const tos = (a: FaqArticle): string[] => [
    ...a.links.map((l) => l.to),
    ...a.blocks.flatMap((b) => b.kind === 'steps'
      ? b.items.map((s) => s.link?.to).filter((x): x is string => Boolean(x)) : []),
  ]
  return articles.flatMap((a) => {
    const at = (detail: string): LintOffence =>
      ({ file: 'src/faq/articles.ts', detail: `статья «${a.id}»: ${detail}` })
    const out: LintOffence[] = []
    if (!a.spec) out.push(at('нет источника — spec обязателен'))
    else if (!existsSync(join(SPEC_ROOT, a.spec))) out.push(at(`spec ${a.spec} не существует`))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.updated) || Number.isNaN(Date.parse(a.updated)))
      out.push(at(`updated «${a.updated}» — не дата`))
    else if (Date.parse(a.updated) > endOfToday())
      out.push(at(`updated «${a.updated}» — дата из будущего`))
    for (const to of tos(a)) {
      if (router.resolve(to).matched.length === 0) out.push(at(`ссылка ${to} — нет в роутере`))
    }
    return out
  })
}

/** таблицы с объявленным исключением — для отчёта заказчику «какие таблицы без фильтров и почему» */
export function filtersExemptions(): { file: string; reason: string }[] {
  return vueFiles().flatMap((file) => appTables(file)
    .map((t) => exemptReason(t.attrs))
    .filter((r): r is string => r !== null)
    .map((reason) => ({ file: rel(file), reason })))
}

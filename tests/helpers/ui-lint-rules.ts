import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parse } from 'vue/compiler-sfc'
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
export const ACCEPTANCE_DIR = join(DOCS_ROOT, 'acceptance')

/** файл теста по имени: pytest (`test_*.py`), vitest и e2e (`*.spec.ts`, `*.test.ts`), чек-лист API */
const TEST_FILE = /(test_[^/]+\.py|e2e_check\.py|[^/]+\.spec\.ts|[^/]+\.test\.ts)$/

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

/** категории причины «вне правила Т12» — закрытый набор: отчёт гона [G19] группирует по ним,
 *  заказчик согласует список причин, как у [G13] */
export const ATTENTION_EXEMPT_CATEGORIES = ['журнал', 'справочник', 'выбор', 'состав', 'агрегат']

/** объявление внимания (Т12): attention="queue|flags" / :attention="'queue'" — или null */
export function attentionKind(attrs: string): 'queue' | 'flags' | null {
  const m = /(?<![\w-])(?::)?attention\s*=\s*"([^"]*)"/.exec(attrs)
  const v = m ? m[1].replace(/^['"]|['"]$/g, '').trim() : ''
  return v === 'queue' || v === 'flags' ? v : null
}

/** причина из attention-exempt="…" / :attention-exempt="'…'" — или null */
export function attentionExempt(attrs: string): string | null {
  const m = /(?<![\w-])(?::)?attention-exempt\s*=\s*"([^"]*)"/.exec(attrs)
  return m ? m[1].replace(/^['"]|['"]$/g, '').trim() : null
}

/** Т12 (заказчик 23.12: «то, что закрыто, то, что не требует от меня внимания, оно должно
 *  быть спрятано»): таблица обязана объявить, рабочий она список или вне правила — текст
 *  нарушения или null */
export function attentionOffence(attrs: string): string | null {
  const kind = attentionKind(attrs)
  const reason = attentionExempt(attrs)
  if (kind) return reason === null ? null : 'объявление и причина вместе — оставьте одно'
  if (reason === null) {
    return 'нет ни attention="queue|flags" (рабочий список), ни attention-exempt="<категория>: <пояснение>"'
  }
  const [category, ...rest] = reason.split(':')
  if (!ATTENTION_EXEMPT_CATEGORIES.includes((category ?? '').trim().toLowerCase())) {
    return `категория вне набора («${category}») — ${ATTENTION_EXEMPT_CATEGORIES.join(', ')}`
  }
  if (rest.join(':').trim().length < 8) {
    return `attention-exempt без содержательного пояснения («${reason}»)`
  }
  return null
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

/** К11 (заказчик 23.12: «скачать шаблон с примерами → загрузить, как во всех импортах.
 *  Плюс аудит всех импортов на это правило + гвард»): выбор файла импорта — только домашним
 *  FileControls и с кнопкой шаблона. Сырой FileUpload не exempt-ится: вне FileControls.vue
 *  ему места нет. Замена файла того же типа внутри мастера и своё поле файла — только с
 *  пометкой «ui-exempt L14: причина» в файле */
const FILE_CONTROLS = 'src/components/FileControls.vue'
const UPLOAD_EXEMPT = 'ui-exempt L14:'

/** нарушения блока загрузки в одном файле: сырой FileUpload вне FileControls, FileControls
 *  без кнопки шаблона, своё поле файла — без пометки-причины */
export function uploadOffences(relPath: string, src: string): string[] {
  const out: string[] = []
  if (/<FileUpload\b/.test(src) && relPath !== FILE_CONTROLS) {
    out.push(`${relPath}: сырой FileUpload — загрузка импорта только блоком FileControls с кнопкой шаблона`)
  }
  if (src.includes(UPLOAD_EXEMPT)) return out
  for (const m of src.matchAll(/<FileControls\b/g)) {
    const end = tagEnd(src, m.index)
    if (end < 0) continue
    const attrs = src.slice(m.index + '<FileControls'.length, end)
    if (!/(?<![\w-]):?template\s*=/.test(attrs) || !/@template\s*=/.test(attrs)) {
      out.push(`${relPath}: FileControls без кнопки шаблона — нужны template= и @template, или пометка «<!-- ui-exempt L14: причина -->»`)
    }
  }
  if (/<input\b[^>]*type="file"/.test(src)) {
    out.push(`${relPath}: своё поле файла без пометки «<!-- ui-exempt L14: причина -->»`)
  }
  return out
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
    title: 'приёмка — диплинками с ролью: хендофф ведёт на гайд, в гайде ссылки «зайди под ⟨роль⟩ → раздел», разделы существуют, в таблицах ссылки короткие',
    run: async () => {
      const handoff = read(HANDOFF)
      const guide = acceptanceGuide(handoff)
      if (!guide) {
        return [{ file: HANDOFF, detail: 'SESSION-HANDOFF.md: нет ссылки на действующий гайд приёмки (acceptance/YYYY-MM-DD-<тема>.md) — без гайда с диплинками работа не сделана (П6)' }]
      }
      const name = relative(DOCS_ROOT, guide)
      if (!existsSync(guide)) return [{ file: HANDOFF, detail: `SESSION-HANDOFF.md: гайд ${name} не существует` }]
      const text = read(guide)
      const deep = deepLinksIn(text)
      if (deep.length < 3) {
        return [{ file: guide, detail: `${name}: диплинков с ролью — ${deep.length}, нужно не меньше 3: гайд пишется ссылками «зайди под ⟨роль⟩ → раздел» (формат — docs/ACCEPTANCE-DEEP-LINKS.md)` }]
      }
      const bare = bareLinkLines(text)
      if (bare.length) {
        return [{ file: guide, detail: `${name}: строка(и) ${bare.join(', ')} — ссылка в таблице только [ссылка](адрес): голый адрес и автоссылка <…> распирают колонку «Ссылка», «Ожидаю» уезжает за экран (П10)` }]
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
  {
    id: 'L11',
    title: 'подсказка из нескольких фактов — строками (К18): текст длиннее строки широкой подсказки без переноса — слитые «кто, когда, почему»',
    run: () => vueFiles().flatMap((file) => tipOffences(rel(file), read(file))),
  },
  {
    id: 'L12',
    title: 'приёмка — колонка «Автотесты»: у каждого шага гайда вывод ✅ / ◐ / руками, у ✅ и ◐ — ссылка на существующий файл теста, у ◐ — что руками (П11)',
    run: () => acceptanceGuides().flatMap((file) => coverageOffences(read(file), (target) => {
      const test = resolve(dirname(file), target)
      return TEST_FILE.test(test) && existsSync(test)
    }).map((o) => ({ file, detail: `${relative(DOCS_ROOT, file)}: строка ${o.line}: ${o.detail}` }))),
  },
  {
    id: 'L13',
    title: 'рабочий список объявлен (Т12): attention="queue|flags" либо attention-exempt="<категория>: <пояснение>" у каждой таблицы',
    run: () => vueFiles().flatMap((file) => appTables(file).flatMap((t, i) => {
      const problem = attentionOffence(t.attrs)
      return problem ? [{ file, detail: `${rel(file)} · таблица ${i + 1}: ${problem}` }] : []
    })),
  },
  {
    id: 'L14',
    title: 'загрузка импорта — блоком FileControls с кнопкой шаблона (К11): сырой FileUpload запрещён, своё поле файла — только с пометкой ui-exempt L14',
    run: () => vueFiles().flatMap((file) => uploadOffences(rel(file), read(file)).map((detail) => ({ file, detail }))),
  },
]

/** видимый текст без комментариев: термин ищем только в том, что читает пользователь
 *  (цитаты заказчика и пояснения в комментариях содержат старое слово законно) */
export function stripComments(src: string): string {
  return src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** К18 (заказчик 23.12: «когда все это слитно, не очень понятно»): подсказка длиннее строки
 *  широкой подсказки (30rem ≈ 70 знаков) без переноса — несколько фактов слитно. Перенос —
 *  «\n» в тексте (показывает .p-tooltip в App.vue), не <br>; одна мысль длиннее порога —
 *  пометка «ui-exempt L11: причина» в файле */
export const TIP_LINE_MAX = 70
/** `${…}` в скелете текста стоит столько знаков — типичные имя или дата */
const TIP_SUB = 24
const TIP_EXEMPT = 'ui-exempt L11:'

interface TipUse { line: number; exp: string }

/** узел шаблона и его свойство — только то, что читает обход (типы AST compiler-sfc не экспортирует) */
interface TplNode { type: number; props?: TplProp[]; children?: TplNode[]; branches?: { children?: TplNode[] }[] }
interface TplProp {
  type: number
  name: string
  loc: { start: { line: number } }
  value?: { content?: string }
  exp?: { type: number; loc: { source: string } }
  arg?: { type: number; content: string }
}

/** подсказки шаблона компонента: v-tooltip, title / :title, атрибут «<что>-tip» (проп с текстом
 *  подсказки — template-tip у FileControls) — выражение текста и строка от начала файла */
export function tipUsesIn(src: string): TipUse[] {
  const { descriptor } = parse(src)
  const tpl = descriptor.template
  if (!tpl?.ast) return []
  const base = tpl.loc.start.line - 1
  const out: TipUse[] = []
  const add = (p: TplProp, exp: string) => { if (exp) out.push({ line: p.loc.start.line + base, exp }) }
  const text = (p: TplProp): string => (p.exp?.type === 4 ? p.exp.loc.source : '')
  const arg = (p: TplProp): string => (p.arg?.type === 4 ? p.arg.content : '')
  const walk = (node: TplNode): void => {
    if (node.type === 9) { node.branches?.forEach((b) => b.children?.forEach(walk)); return }
    if (node.type !== 1) return
    for (const p of node.props ?? []) {
      if (p.type === 7 && p.name === 'tooltip') add(p, text(p))
      else if (p.type === 6 && (p.name === 'title' || /-tip$/.test(p.name))) add(p, p.value?.content ?? '')
      else if (p.type === 7 && p.name === 'bind' && /^(title|.*-?tip)$/i.test(arg(p))) add(p, text(p))
    }
    node.children?.forEach(walk)
  }
  // обход — с детей корня: сам корень (type 0) — не элемент, старт с него давал пустой обход
  ;(tpl.ast.children as unknown as TplNode[]).forEach(walk)
  return out
}

/** литерал с позиции кавычки: текст («\n» → перенос, `${…}` — TIP_SUB знаков-заполнителей) и
 *  позиция после него */
function readLiteral(code: string, i: number): { text: string; end: number } {
  const quote = code[i]!
  let text = ''
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === '\\') { text += code[j + 1] === 'n' ? '\n' : code[j + 1]; j++; continue }
    if (code[j] === quote) return { text, end: j + 1 }
    if (quote === '`' && code[j] + code[j + 1] === '${') {
      let depth = 1
      const from = j + 2
      for (j = from; j < code.length && depth; j++) {
        if (code[j] === "'" || code[j] === '"' || code[j] === '`') { j = readLiteral(code, j).end - 1; continue }
        if (code[j] === '{') depth++
        else if (code[j] === '}') depth--
      }
      text += '\u0000'.repeat(TIP_SUB)
      j--
    } else text += code[j]
  }
  return { text, end: code.length }
}

/** лексемы кода: литерал (текст; `${…}` — заполнитель), имя (не после точки и не ключ объекта),
 *  пробел, «+» и комментарий — зазор (не разрывает склейку), прочее — разрыв */
function* lexemes(code: string): Generator<{ lit?: string; name?: string; gap?: boolean }> {
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!
    if (ch === "'" || ch === '"' || ch === '`') {
      const lit = readLiteral(code, i)
      yield { lit: lit.text }
      i = lit.end - 1
    } else if (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
      const k = code.indexOf(code[i + 1] === '*' ? '*/' : '\n', i)
      if (k < 0) return
      i = k + 1
      yield { gap: true }
    } else if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1
      while (j < code.length && /[\w$]/.test(code[j]!)) j++
      const before = code.slice(0, i).trimEnd().at(-1)
      const key = (before === '{' || before === ',') && /^\s*:/.test(code.slice(j))
      yield code[i - 1] === '.' || key ? {} : { name: code.slice(i, j) }
      i = j - 1
    } else yield /[\s+]/.test(ch) ? { gap: true } : {}
  }
}

/** «прогоны» литералов кода: склеенные «+» и части одного шаблона — один текст; имя и прочий
 *  код разрывают прогон, комментарии не читаются */
export function textRunsIn(code: string): string[] {
  const runs: string[] = []
  let run = ''
  for (const lex of lexemes(code)) {
    if (lex.lit !== undefined) run += lex.lit
    else if (!lex.gap && run) { runs.push(run); run = '' }
  }
  if (run) runs.push(run)
  return runs
}

const namesIn = (code: string): string[] =>
  [...lexemes(code)].flatMap((lex) => (lex.name ? [lex.name] : []))

/** код модуля: скрипт SFC или текст .ts; вне src и несуществующий — null */
const moduleCache = new Map<string, string | null>()
function moduleCode(relPath: string): string | null {
  const hit = moduleCache.get(relPath)
  if (hit !== undefined) return hit
  const full = join(FRONT_ROOT, relPath)
  const code = existsSync(full) ? read(full) : null
  const out = code === null ? null : relPath.endsWith('.vue') ? scriptOf(code) : code
  moduleCache.set(relPath, out)
  return out
}
function scriptOf(src: string): string {
  const { descriptor } = parse(src)
  return `${descriptor.scriptSetup?.content ?? ''}\n${descriptor.script?.content ?? ''}`
}

const TOP_STATEMENT = /^(?:export\s+)?(?:(?:async\s+)?(?:const|let|function|class|type|interface|enum)\b|import\b)/m

/** объявление имени в модуле — от строки объявления до следующего оператора верхнего уровня
 *  (аннотация типа пропускается) */
export function declRegion(module: string, name: string): string | null {
  const m = new RegExp(`^(?:export\\s+)?(?:(?:async\\s+)?function\\s+${name}\\b|(?:const|let)\\s+${name}\\s*(?::[^=]*)?=)`, 'm')
    .exec(module)
  if (!m) return null
  const next = TOP_STATEMENT.exec(module.slice(m.index + m[0].length))
  return module.slice(m.index, m.index + m[0].length + (next ? next.index : module.length))
}

/** имя объявлено в самом файле или импортировано из относительного модуля src */
export function declIn(file: string, name: string): { file: string; name: string } | null {
  const module = moduleCode(file)
  if (module && declRegion(module, name)) return { file, name }
  for (const m of module?.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g) ?? []) {
    if (!m[2]!.startsWith('.')) continue
    for (const part of m[1]!.split(',')) {
      const [orig, alias] = part.trim().split(/\s+as\s+/)
      if ((alias ?? orig) !== name) continue
      const base = join(file, '..', m[2]!)
      const found = ['.ts', '.vue', '/index.ts'].map((ext) => base + ext).find((f) => existsSync(join(FRONT_ROOT, f)))
      if (found) return { file: found, name: orig! }
    }
  }
  return null
}

/** строки-факты склеены в одну: литеральный массив из двух и более текстов соединён
 *  .join('<разделитель без переноса>') — переносами его собрал бы .join('\\n') */
export function gluedJoinsIn(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/\.join\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g)) {
    if (m[1]!.includes('\\n')) continue
    // литерал массива слева от .join (не выборка x[i]) и до .join — только простые вызовы методов
    const open = code.lastIndexOf('[', m.index)
    if (open < 0 || /[\w\])'"`]/.test(code[open - 1] ?? '')) continue
    const close = code.indexOf(']', open)
    if (close < 0 || !/^(?:\s*\.\w+\([^()]*\))*$/.test(code.slice(close + 1, m.index))) continue
    const texts = [...lexemes(code.slice(open, m.index))].flatMap((lex) => (lex.lit?.trim() ? [lex.lit] : []))
    if (texts.length >= 2) out.push(texts.join(', '))
  }
  return out
}

/** нарушения К18 в компоненте: каждая подсказка — её выражение и тексты объявлений, на которые
 *  оно ссылается (функция, константа, импорт домена — по именам, без соглашения об именовании) */
export function tipOffences(relPath: string, src: string): LintOffence[] {
  if (src.includes(TIP_EXEMPT)) return []
  // скрипт этого файла — из переданного текста (не перечитывая с диска): объявления ищутся в нём
  moduleCache.set(relPath, scriptOf(src))
  const show = (text: string) => text.replace(/\u0000+/g, '…')
  const seen = new Set<string>()
  // глубина 2: выражение → функция подсказки → её константа (headTip → HEAD_TIP), дальше — чужой код
  const visit = (file: string, code: string, depth: number): string[] => {
    const found = [
      ...textRunsIn(code).filter((t) => t.length > TIP_LINE_MAX && !t.includes('\n')).map((t) => `без переносов длиннее ${TIP_LINE_MAX} знаков — «${show(t)}»`),
      ...gluedJoinsIn(code).map((t) => `строки склеены .join(…) — «${show(t)}»`),
    ]
    if (depth >= 2) return found
    for (const name of namesIn(code)) {
      const decl = declIn(file, name)
      const at = decl && `${decl.file}:${decl.name}`
      if (!decl || !at || seen.has(at)) continue
      seen.add(at)
      found.push(...visit(decl.file, declRegion(moduleCode(decl.file) ?? '', decl.name) ?? '', depth + 1))
    }
    return found
  }
  return tipUsesIn(src).flatMap((use) => visit(relPath, use.exp, 0).map((problem) => ({
    file: join(FRONT_ROOT, relPath),
    detail: `${relPath}:${use.line}: подсказка ${problem}; текст: ${use.exp} — факты строками «метка: значение», блоки через пустую строку`,
  })))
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
 *  голая ссылка, [текст](ссылка) и автоссылка <ссылка> читаются одинаково — в таблицах гайда
 *  допустима только вторая (bareLinkLines) */
export function deepLinksIn(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^)\s<>]+\/#\/[^)\s<>]+/g)].map((m) => m[0]).filter((l) => /[?&]as=/.test(l))
}

/** номера строк таблиц гайда со ссылкой на стенд не в форме [текст](адрес) — голой или автоссылкой
 *  <адрес> (П10): длинный адрес распирает колонку «Ссылка», и «Ожидаю» уезжает за экран */
export function bareLinkLines(text: string): number[] {
  return text.split('\n').flatMap((line, i) =>
    !line.startsWith('|') ? [] : /https?:\/\//.test(line.replace(/\[[^\]]*\]\(https?:\/\/[^)\s]+\)/g, '')) ? [i + 1] : [])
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

/** действующие гайды приёмки — файлы верхнего уровня `docs/acceptance/` (архив принятых лежит ниже, гвард его не читает) */
export function acceptanceGuides(): string[] {
  return existsSync(ACCEPTANCE_DIR)
    ? readdirSync(ACCEPTANCE_DIR).filter((name) => name.endsWith('.md')).sort().map((name) => join(ACCEPTANCE_DIR, name))
    : []
}

/** что не так с ячейкой «Автотесты» шага (null — верно). Отметка — первым знаком ячейки:
 *  `✅ [тест](файл)` — покрыто; `◐ частично: [тест](файл) — что покрыто; руками: что проверить заказчику`;
 *  `руками` — тестов нет. testFile(target) — ссылка ведёт на файл теста (путь — от папки гайда) */
export function coverageProblem(cell: string, testFile: (target: string) => boolean): string | null {
  const hint = '✅ [тест](файл) / ◐ частично: что руками / руками'
  const links = [...cell.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]!)
  if (/^руками/.test(cell)) {
    return links.length ? '«руками» со ссылкой на тест: есть проверенный тестом путь — значит ◐ частично' : null
  }
  if (!/^[✅◐]/.test(cell)) return cell ? `отметка «${cell.slice(0, 40)}» не распознана — ${hint}` : `нет отметки — ${hint}`
  if (!links.length) return 'покрыт, а ссылки на файл теста нет'
  const broken = links.filter((target) => !testFile(target))
  if (broken.length) {
    return `ссылка «${broken.join('», «')}» — файл теста не найден (путь от папки гайда; тест — test_*.py, *.spec.ts, *.test.ts, e2e_check.py)`
  }
  // у ◐ заказчик читает, что осталось руками (заказчик 23.12: «если это покрыто частично, значит пояснение,
  // что покрыто частично, что я сам должен там проверить») — без слова «руками» пояснения нет
  return cell.startsWith('◐') && !/руками/i.test(cell) ? 'частично — нет пояснения, что проверить руками' : null
}

/** нарушения колонки «Автотесты» гайда приёмки (П11): шаг — строка таблицы с номером в первой ячейке
 *  (буквенный суффикс и якорь `<a id="t-…">` допустимы), колонка — по заголовку её таблицы */
export function coverageOffences(md: string, testFile: (target: string) => boolean = () => true): { line: number; detail: string }[] {
  const lines = md.split('\n')
  let at = -1 // индекс колонки «Автотесты» в текущей таблице
  const out: { line: number; detail: string }[] = []
  lines.forEach((line, i) => {
    if (!line.startsWith('|')) { at = -1; return }
    const row = line.split('|').map((c) => c.trim())
    // первая строка таблицы — заголовок
    if (i === 0 || !lines[i - 1]!.startsWith('|')) at = row.indexOf('Автотесты')
    const num = /^(\d+[а-я]*)/.exec(row[1] ?? '')?.[1]
    if (!num) return
    const problem = at < 0 ? 'в таблице шагов нет колонки «Автотесты»' : coverageProblem(row[at] ?? '', testFile)
    if (problem) out.push({ line: i + 1, detail: `шаг ${num}: ${problem}` })
  })
  return out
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

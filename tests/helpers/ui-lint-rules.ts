import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * Статические гварды правил интерфейса (реестр правил — docs/standards/UI-RULES.md в корне
 * рабочей папки): читают исходники и падают на нарушении. Идентификаторы L1, L2, L4…L7 реестр
 * указывает в колонке «Гвард»; реестр сверяет tests/ui-rules-registry.spec.ts (L3).
 */

export const FRONT_ROOT = resolve(__dirname, '../..')
export const REGISTRY = resolve(FRONT_ROOT, '../docs/standards/UI-RULES.md')

export interface LintOffence { file: string; detail: string }
export interface LintRule { id: string; title: string; run: () => LintOffence[] }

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

/** таблицы с объявленным исключением — для отчёта заказчику «какие таблицы без фильтров и почему» */
export function filtersExemptions(): { file: string; reason: string }[] {
  return vueFiles().flatMap((file) => appTables(file)
    .map((t) => exemptReason(t.attrs))
    .filter((r): r is string => r !== null)
    .map((reason) => ({ file: rel(file), reason })))
}

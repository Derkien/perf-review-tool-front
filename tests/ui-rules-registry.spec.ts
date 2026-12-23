import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FRONT_ROOT, LINT_RULES, REGISTRY } from './helpers/ui-lint-rules'

// L3: реестр правил интерфейса (docs/standards/UI-RULES.md) — единый источник номеров
// правил для заказчика, исполнителей, проверяльщика и гвардов. Правило без гварда не
// принимается (П5): у каждой строки реестра есть гвард, каждый гвард из кода указан
// в реестре. Реестр лежит в репозитории спек (рядом с фронтом) — как openapi-схема
// для codegen; без него гейт падает, а не молчит.

const E2E_RULES = join(FRONT_ROOT, 'e2e/ui-rules.spec.ts')
const SELF = 'L3'

const read = (file: string): string => readFileSync(file, 'utf8')

interface Row { id: string; guards: string[] }

/** строки вида «| Т2 | правило | цитата | G13, L1 |» — id, четыре колонки */
function registryRows(text: string): Row[] {
  return text.split('\n').flatMap((line) => {
    const cells = line.split('|').map((c) => c.trim())
    if (cells.length < 6 || !/^[ТНКФП]\d+$/.test(cells[1])) return []
    // гварды перечислены через запятую; запятые внутри пояснения проверяльщика — не разделитель
    return [{ id: cells[1], guards: cells[4] ? cells[4].split(/,\s+(?=(?:G\d+|L\d+|vitest:|e2e:|pytest:|проверяльщик:|процесс:))/) : [] }]
  })
}

const gonIds = (spec: string): string[] => [...spec.matchAll(/^\s*test\('\[(G\d+)\]/gm)].map((m) => m[1])

describe('реестр правил интерфейса', () => {
  const text = existsSync(REGISTRY) ? read(REGISTRY) : ''
  const rows = registryRows(text)
  const gons = existsSync(E2E_RULES) ? gonIds(read(E2E_RULES)) : []
  const lintIds = [...LINT_RULES.map((r) => r.id), SELF]
  const declared = new Set(rows.flatMap((r) => r.guards))

  it('[L3] реестр на месте и содержит правила всех пяти групп', () => {
    expect(text, `нет файла ${REGISTRY}`).not.toBe('')
    for (const group of ['Т', 'Н', 'К', 'Ф', 'П']) expect(rows.some((r) => r.id.startsWith(group)), group).toBe(true)
  })

  it('[L3] у каждого правила есть гвард известного вида', () => {
    const known = /^(G\d+|L\d+|vitest:\S+|e2e:\S+|pytest:\S+|проверяльщик:\s*\S.{9,}|процесс:\S+.*)$/
    const problems = rows.flatMap((row) => {
      if (row.guards.length === 0) return [`${row.id}: нет гварда — правило без гварда не принимается (П5)`]
      return row.guards.filter((g) => !known.test(g)).map((g) => `${row.id}: гвард «${g}» неизвестного вида`)
    })
    expect(problems).toEqual([])
  })

  it('[L3] гварды из кода указаны в реестре и существуют', () => {
    const missing = rows.flatMap((r) => r.guards).flatMap((g) => {
      if (/^G\d+$/.test(g)) return gons.includes(g) ? [] : [`в e2e/ui-rules.spec.ts нет теста [${g}]`]
      if (/^L\d+$/.test(g)) return lintIds.includes(g) ? [] : [`нет линта ${g}`]
      const file = /^vitest:(.+)$/.exec(g)?.[1]
      if (file) return existsSync(join(FRONT_ROOT, 'tests', file)) ? [] : [`нет tests/${file}`]
      const spec = /^e2e:(.+)$/.exec(g)?.[1]
      if (spec) return existsSync(join(FRONT_ROOT, 'e2e', spec)) ? [] : [`нет e2e/${spec}`]
      // гвард на стороне api: файл теста в соседнем репозитории
      const pytest = /^pytest:(.+)$/.exec(g)?.[1]
      if (pytest) return existsSync(join(FRONT_ROOT, '..', 'perf-review-tool-api', 'tests', pytest)) ? [] : [`нет tests/${pytest} в api`]
      return []
    })
    expect(missing).toEqual([])
    const orphan = [...gons, ...lintIds].filter((id) => !declared.has(id))
    expect(orphan, 'гварды есть в коде, но не указаны в реестре').toEqual([])
  })
})

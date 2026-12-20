import { describe, expect, it } from 'vitest'
import { appTablesIn, exemptReason, LINT_RULES } from './helpers/ui-lint-rules'

// Статические гварды правил интерфейса: идентификаторы L1…L5 — из реестра
// docs/standards/UI-RULES.md (колонка «Гвард»); реестр сверяет ui-rules-registry.spec.ts.
// Правило без проверки — не правило: нарушение в исходниках падает здесь, в гейте.

describe('линт правил интерфейса', () => {
  for (const rule of LINT_RULES) {
    it(`[${rule.id}] ${rule.title}`, () => {
      const offences = rule.run()
      expect(offences.map((o) => o.detail), `нарушений: ${offences.length}`).toEqual([])
    })
  }

  it('разбор <AppTable>: «>» в атрибутах, самозакрытый тег, причина исключения', () => {
    const src = [
      '<AppTable :value="rows" :selectable="(r) => r.n > 1" filters-exempt="окно выбора до 20 строк">',
      '  <template #filters><InputText /></template>',
      '</AppTable>',
      '<AppTable :value="x" :filters-exempt="\'текст\'" />',
    ].join('\n')
    expect(appTablesIn(src).map((t) => exemptReason(t.attrs))).toEqual(['окно выбора до 20 строк', 'текст'])
    expect(appTablesIn(src)[0].body).toContain('#filters')
    expect(exemptReason(':value="a > b"')).toBeNull()
  })
})

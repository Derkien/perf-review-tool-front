import { describe, expect, it } from 'vitest'
import { appTablesIn, deepLinkProblem, deepLinksIn, exemptReason, importTermOffence, interruptCallerOffence, interruptNamesIn, LINT_RULES } from './helpers/ui-lint-rules'

// Статические гварды правил интерфейса: // правил интерфейса: идентификаторы L1, L2, L4…L8 — из реестра
// docs/standards/UI-RULES.md (колонка «Гвард»); реестр сверяет ui-rules-registry.spec.ts.
// L8 (приёмка диплинками) читает гайд приёмки и роутер — потому async.
// Правило без проверки — не правило: нарушение в исходниках падает здесь, в гейте.

describe('линт правил интерфейса', () => {
  for (const rule of LINT_RULES) {
    it(`[${rule.id}] ${rule.title}`, async () => {
      const offences = await rule.run()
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

  it('[L8] диплинк приёмки: формат, роль, раздел', () => {
    // заказчик 22.12: «переходя по ним я попадал сразу в нужный раздел, который должен
    // проверять с нужной ролью»
    const base = 'http://localhost:8080/#'
    expect(deepLinkProblem(`${base}/login?as=Admin@itgri.ru&role=admin&redirect=%2Fadmin%2Fusers`))
      .toEqual({ route: '/admin/users', problem: null })
    expect(deepLinkProblem(`${base}/assessments?as=backendov_b_b@itgri.ru&role=employee`))
      .toEqual({ route: '/assessments', problem: null })
    expect(deepLinkProblem(`${base}/login?as=backendov_b_b@itgri.ru&role=root&redirect=%2Fadmin`).problem)
      .toContain('роль «root»')
    expect(deepLinkProblem(`${base}/login?as=petja&role=admin&redirect=%2Fadmin`).problem).toContain('не email')
    expect(deepLinkProblem(`${base}/login?as=admin@itgri.ru&role=admin`).problem).toContain('redirect')
    // ссылка без роли входа — обычная, гайд считать диплинками не может
    const guide = '→ [шаг](http://localhost:8080/#/login?as=a@itgri.ru&role=admin&redirect=%2Fadmin) и [вид](http://localhost:8080/#/staff)'
    expect(deepLinksIn(guide)).toEqual(['http://localhost:8080/#/login?as=a@itgri.ru&role=admin&redirect=%2Fadmin'])
    // автоссылка <…> (как в таблицах гида) — закрывающая скобка не часть адреса
    expect(deepLinksIn('| 1 | шаг | <http://localhost:8080/#/login?as=a@itgri.ru&role=admin&redirect=%2Fadmin> |'))
      .toEqual(['http://localhost:8080/#/login?as=a@itgri.ru&role=admin&redirect=%2Fadmin'])
  })

  it('[L7] термин импорта: «направление» ловится в видимом тексте, не в комментариях', () => {
    // заказчик 21.12: «Не пакетом направления, а тип или вид импорта»
    expect(importTermOffence('<Select placeholder="Направление" />')).toContain('«направление»')
    expect(importTermOffence('const label = `Пакеты направления`')).not.toBeNull()
    // цитата заказчика и пояснение в комментариях содержат старое слово законно
    expect(importTermOffence('<!-- заказчик: «пакетом направления» → «тип импорта» -->\n<label>Тип импорта</label>')).toBeNull()
    expect(importTermOffence('// страница направления (старый термин)\nconst types = 1')).toBeNull()
  })

  it('[L9] разбор прерываний: имена из endpoints, окно причины или пометка ui-exempt Ф6', () => {
    // заказчик 22.12 (order:79, Ф6): «если отмена, то почему, аннулировать, то почему…»
    const endpoints = [
      `async cancelCycle(id: number): Promise<unknown> {`,
      `  const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/cancel', {})`,
      `},`,
      `async listCycles(): Promise<unknown> {`,
      `  const { data } = await client.GET('/reviews/cycles', {})`,
      `},`,
      `async decide(id: number, action: string): Promise<unknown> {`,
      `  const path = action === 'skip' ? '/admin/hr-events/decisions/{id}/skip' : '/apply'`,
      `},`,
    ].join('\n')
    expect(interruptNamesIn(endpoints)).toEqual(['cancelCycle', 'decide'])
    const names = ['cancelCycle']
    // зовёт без окна — нарушение; с ReasonDialog / AnnulSessionDialog / пометкой — нет
    expect(interruptCallerOffence('src/views/X.vue', `await api.cancelCycle(1)`, names))
      .toContain('вызывает прерывание (cancelCycle)')
    expect(interruptCallerOffence('src/views/X.vue', `<ReasonDialog />`, names)).toBeNull()
    expect(interruptCallerOffence('src/views/X.vue', `<AnnulSessionDialog />`, names)).toBeNull()
    expect(interruptCallerOffence('src/views/X.vue', '<!-- ui-exempt Ф6: правка, не отмена -->', names)).toBeNull()
    // не зовёт — не нарушение
    expect(interruptCallerOffence('src/views/Y.vue', 'const cancelCycle = 1', names)).toBeNull()
  })

  it('[L10] разбор статей FAQ: источник существует, дата — дата, ссылки резолвит роутер', async () => {
    // заказчик 22.12 (order:87, П9): «следи за фактами, которые туда кладем, чтобы они
    // бились с функционалом системы… ну и там ссылки на разделы должны быть»
    const { faqOffences } = await import('./helpers/ui-lint-rules')
    const good = {
      id: 'x', title: 'X', summary: '', updated: '2026-12-22',
      spec: 'docs/USER-GUIDE.md',
      links: [{ label: 'Оценки', to: '/assessments' }],
      blocks: [{ kind: 'p', text: 'Текст.' }] as never,
    }
    expect(await faqOffences([{ ...good }])).toEqual([])
    const bad = [
      { ...good, id: 'no-spec', spec: 'openspec/specs/net-takogo/spec.md' },
      { ...good, id: 'bad-link', links: [{ label: 'Битая', to: '/net-razdela' }] },
      { ...good, id: 'bad-date', updated: 'вчера' },
      { ...good, id: 'future-date', updated: '2999-01-01' },
      { ...good, id: 'bad-step-link',
        blocks: [{ kind: 'steps', items: [{ text: 'Шаг', link: { label: 'Битая', to: '/net-razdela' } }] }] as never },
    ]
    const offences = await faqOffences(bad as never[])
    const at = (id: string) => offences.filter((o) => o.detail.includes(id)).map((o) => o.detail)
    expect(at('no-spec')[0]).toContain('не существует')
    expect(at('bad-link')[0]).toContain('нет в роутере')
    expect(at('bad-date')[0]).toContain('дата')
    expect(at('future-date')[0]).toContain('из будущего')
    expect(at('bad-step-link')[0]).toContain('нет в роутере')
  })
})

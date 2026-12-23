import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// у AppTable нет зависимости от сервиса тостов (выгрузка не тостит) — мок не нужен

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { defineComponent, h, nextTick, ref } from 'vue'
import Column from 'primevue/column'
import AppTable from '../src/components/AppTable.vue'
import MassActionBar from '../src/components/MassActionBar.vue'
import { localIsoDate } from '../src/domain/date'

function rows(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Строка ${i + 1}` }))
}

describe('AppTable: системный компонент таблиц', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('≤20 строк — пагинатор скрыт; >20 — показан (авто-правило)', async () => {
    const small = mount(AppTable, { props: { value: rows(5), tableTestid: 't1' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(small.find('.p-paginator').exists()).toBe(false)
    expect(small.find('[data-testid="t1-empty"]').exists()).toBe(false)

    const big = mount(AppTable, { props: { value: rows(21), tableTestid: 't2' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(big.find('.p-paginator').exists()).toBe(true)
    expect(big.text()).toContain('1–20 из 21')
  })

  it('объявление внимания (Т12): queue / flags / exempt с причиной / none — без объявления', () => {
    const root = (props: Record<string, unknown>) => mount(AppTable,
      { props: { value: rows(1), tableTestid: 'ta', ...props },
        slots: { default: () => h(Column, { field: 'name', header: 'N' }) } }).find('.app-table')
    expect(root({}).attributes('data-attention')).toBe('none')
    expect(root({ attention: 'queue' }).attributes('data-attention')).toBe('queue')
    expect(root({ attention: 'flags' }).attributes('data-attention')).toBe('flags')
    const exempt = root({ attentionExempt: 'журнал: записи читают, по ним не работают' })
    expect(exempt.attributes('data-attention')).toBe('exempt')
    expect(exempt.attributes('data-attention-exempt')).toBe('журнал: записи читают, по ним не работают')
  })

  it('пустое значение — заглушка «Нет данных» (пагинатора нет)', () => {
    const w = mount(AppTable, { props: { value: [], tableTestid: 't3' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(w.find('[data-testid="t3-empty"]').text()).toBe('Нет данных')
    expect(w.find('.p-paginator').exists()).toBe(false)
  })

  // lazy-таблицы (реестр заданий, сессий, журналы): страницы грузит сервер, total знает
  // он — явный paginator побеждает авто-правило «строк больше rows», иначе полная
  // страница (50 из 120) оставалась без пагинатора
  it('lazy-таблица: явный paginator побеждает авто-правило — полная страница не теряет пагинатор', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const full = mount(AppTable, {
      attrs: { lazy: true, rows: 50, paginator: true, totalRecords: 120, first: 0 },
      props: { value: rows(50), tableTestid: 't-lazy' }, slots: { default: col },
    })
    expect(full.find('.p-paginator').exists()).toBe(true)
    // явный false — тоже побеждает (авто-правило на 21 строке включило бы пагинатор)
    const off = mount(AppTable, {
      attrs: { paginator: false }, props: { value: rows(21), tableTestid: 't-lazy-off' },
      slots: { default: col },
    })
    expect(off.find('.p-paginator').exists()).toBe(false)
  })

  it('строка фильтров — слот + счётчик строк', () => {
    const w = mount(AppTable, {
      props: { value: rows(7), tableTestid: 't4' },
      slots: {
        default: () => h(Column, { field: 'name', header: 'N' }),
        filters: () => h('input', { placeholder: 'поиск' }),
      },
    })
    expect(w.find('.app-table-filters input').exists()).toBe(true)
    expect(w.find('.app-table-count').text()).toBe('строк: 7')
  })

  // единый формат таблиц: фильтры — одним блоком над таблицей; быстрые фильтры
  // (плашки с числом) — вторым рядом того же блока
  it('фильтры — одним блоком: поля первым рядом, слот #quick — вторым; счётчик всегда, у lazy-таблицы — total', () => {
    const both = mount(AppTable, {
      props: { value: rows(2), total: 37, tableTestid: 't4b' },
      slots: {
        default: () => h(Column, { field: 'name', header: 'N' }),
        filters: () => h('input', { placeholder: 'поиск' }),
        quick: () => h('button', { class: 'fchip' }, 'Просрочено · 3'),
      },
    })
    const block = both.find('.app-table-filters')
    const lines = block.findAll('.app-table-row')
    expect(lines).toHaveLength(2)
    expect(lines[0]!.find('input').exists()).toBe(true)
    expect(lines[1]!.find('.fchip').text()).toBe('Просрочено · 3')
    // счётчик — один, в последнем ряду: для lazy-таблицы это total, а не размер страницы
    expect(block.findAll('.app-table-count')).toHaveLength(1)
    expect(lines[1]!.find('.app-table-count').text()).toBe('строк: 37')
    expect(lines[0]!.find('.app-table-count').exists()).toBe(false)

    // только быстрые фильтры — блок есть, счётчик в их ряду
    const quickOnly = mount(AppTable, {
      props: { value: rows(3), tableTestid: 't4c' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }),
               quick: () => h('button', { class: 'fchip' }, 'Все · 3') },
    })
    expect(quickOnly.findAll('.app-table-row')).toHaveLength(1)
    expect(quickOnly.find('.app-table-count').text()).toBe('строк: 3')
    // таблице без фильтров — свой блок из одной строки: счётчик и «Скачать таблицу»
    // (кнопка выгрузки — у каждой таблицы, ui-rules-guard)
    const bare = mount(AppTable, { props: { value: rows(1), tableTestid: 't4d' },
                                  slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(bare.find('.app-table-filters [data-testid="table-export"]').exists()).toBe(true)
    expect(bare.find('.app-table-count').text()).toBe('строк: 1')
  })

  // плавающая шапка (ui-design-system «Шапка таблицы — плавающая»): «текущая» таблица
  // (app-table-flow) держит фильтры и заголовки прибитыми к странице; со scroll-height
  // не течёт — своя прокрутка, шапку прибивает PrimeVue; объявленная scrollable течёт,
  // пока вписывается в панель (в jsdom ширины нет — вписывается; замер ширины — e2e)
  it('плавающая шапка: flow у таблицы со страницей; без flow — только при своей прокрутке по высоте', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const table = (attrs: Record<string, unknown>, testid: string) =>
      mount(AppTable, { attrs, props: { value: rows(2), tableTestid: testid }, slots: { default: col } })
    expect(table({}, 'f1').classes()).toContain('app-table-flow')
    expect(table({ scrollable: true }, 'f2').classes()).toContain('app-table-flow')
    expect(table({ scrollable: true, 'scroll-height': '560px' }, 'f3').classes())
      .not.toContain('app-table-flow')
    // высота блока фильтров — переменной корня (под неё прибиваются заголовки)
    const withFilters = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'f4' },
      slots: { default: col, filters: () => h('input') },
    })
    expect(withFilters.attributes('style')).toContain('--filters-h')
  })

  // слот #actions (ui-design-system «Обновление таблицы — в прибитом блоке»): кнопка
  // перечитывания живёт в блоке фильтров — в последнем его ряду, рядом со счётчиком
  it('слот #actions — в последнем ряду блока фильтров, рядом со счётчиком строк', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const act = () => h('button', { 'aria-label': 'Обновить' }, 'r')
    const withQuick = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a1' },
      slots: { default: col, filters: () => h('input'), quick: () => h('span', { class: 'chip' }, 'q'),
               actions: act },
    })
    const rowsQ = withQuick.findAll('.app-table-row')
    expect(rowsQ).toHaveLength(2)
    expect(rowsQ[0]!.find('button').exists()).toBe(false)
    expect(rowsQ[1]!.find('button[aria-label="Обновить"]').exists()).toBe(true)
    expect(rowsQ[1]!.find('.app-table-count').text()).toBe('строк: 2')
    // без быстрых фильтров последний ряд — ряд полей
    const noQuick = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a2' },
      slots: { default: col, filters: () => h('input'), actions: act },
    })
    expect(noQuick.findAll('.app-table-row')).toHaveLength(1)
    expect(noQuick.find('.app-table-row button[aria-label="Обновить"]').exists()).toBe(true)
    // без слота кнопки вызова нет (дефолтная «Скачать таблицу» — у каждой таблицы)
    const bare = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'a3' },
      slots: { default: col, filters: () => h('input') },
    })
    expect(bare.find('.app-table-filters button[aria-label="Обновить"]').exists()).toBe(false)
  })

  it('выбор по ключам: чекбокс строки кликом, select-all с indeterminate', async () => {
    const selected = ref(new Set<string>(['2']))
    const toggle = (k: string) => {
      const n = new Set(selected.value)
      n.has(k) ? n.delete(k) : n.add(k)
      selected.value = n
    }
    const host = defineComponent({
      setup: () => () => h(AppTable, {
        value: rows(3), rowKey: 'id', tableTestid: 't5',
        selectedKeys: selected.value, onToggleKey: toggle,
      }, () => [h(Column, { field: 'name', header: 'N' })]),
    })
    const w = mount(host)
    // клик по чекбоксу строки 1 → emit toggle-key
    await w.find('[data-testid="t5-check-1"]').find('input').trigger('change')
    expect(selected.value.has('1')).toBe(true)
    expect(selected.value.has('2')).toBe(true)   // прежний выбор живёт
    // indeterminate на select-all (выбраны не все)
    expect(w.find('[data-testid="t5-check-all"]').attributes('data-p-indeterminate')).toBeDefined()
  })

  // Т7 (change tables-select-all; заказчик 23.12: «Стоит галочка в шапке таблицы… Она
  // отмечена как чекнутая, но никакие галочки дальше не чекаются. Как будто бы
  // масс-экшен не работает»; «если в таблице масс-экшены не предусмотрены, не выводи
  // эту колонку. Зачем эта пустая галочка, которая вызывает недоумевание только?»):
  // строк, к которым применимо массовое действие, нет — колонки выбора нет вовсе.
  // Прежде «выбраны все» считался every по пустому набору (true): шапка выглядела
  // отмеченной, клик лишь очищал пустой выбор; выключенная пустая шапка — недоумение
  it('строки есть, выбираемых нет — колонки выбора нет (ни шапки, ни галочек); пустая таблица — тоже', () => {
    const table = (value: object[], testid: string) => mount(AppTable, {
      props: { value, rowKey: 'id', tableTestid: testid, selectedKeys: new Set<string>(),
        selectable: () => false },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) },
    })
    const filled = table(rows(3), 't7a')
    expect(filled.find('[data-testid="t7a-check-all"]').exists(), 'шапки выбора нет').toBe(false)
    expect(filled.find('[data-testid^="t7a-check-"]').exists(), 'галочек нет ни у одной строки').toBe(false)
    // данные таблицы не задеты
    expect(filled.text()).toContain('Строка 2')
    const empty = table([], 't7e')
    expect(empty.find('[data-testid="t7e-check-all"]').exists(), 'пустой таблице — без колонки').toBe(false)
  })

  // выбираемые есть — шапка отмечает именно их (не неприменимые), масса считает выбор;
  // после массового действия строки перестали быть применимыми и выбор снят (как в
  // «Анкетах цикла» после рассылки) — колонка выбора уходит
  it('есть выбираемые — клик по шапке отмечает их, масса считает; выбирать стало нечего — колонки выбора нет', async () => {
    const tableRows = ref(rows(3).map((r) => ({ ...r, applicable: r.id !== 2 })))
    const selected = ref(new Set<string>())
    const selectable = (row: object) => (row as { applicable: boolean }).applicable
    const host = defineComponent({
      setup: () => () => h('div', [
        h(AppTable, {
          value: tableRows.value, rowKey: 'id', tableTestid: 't7b',
          selectedKeys: selected.value, selectable,
          onToggleAll: (checked: boolean) => {
            selected.value = new Set(checked
              ? tableRows.value.filter(selectable).map((r) => String(r.id)) : [])
          },
        }, () => [h(Column, { field: 'name', header: 'N' })]),
        h(MassActionBar, { count: selected.value.size }),
      ]),
    })
    const w = mount(host)
    const head = () => w.find('[data-testid="t7b-check-all"]')
    expect(head().find('input').attributes('disabled')).toBeUndefined()
    expect(w.find('[data-testid="t7b-check-2"]').exists()).toBe(false) // неприменимая — без галочки

    await head().find('input').trigger('change')
    expect([...selected.value]).toEqual(['1', '3'])
    expect(w.find('[data-testid="t7b-check-1"]').attributes('data-p-checked')).toBe('true')
    expect(w.find('[data-testid="t7b-check-3"]').attributes('data-p-checked')).toBe('true')
    expect(head().attributes('data-p-checked')).toBe('true') // выбраны все выбираемые
    expect(w.find('.mass-bar').text()).toContain('выбрано: 2')

    // массовое действие выполнено: применять больше не к чему, выбор снят
    tableRows.value = tableRows.value.map((r) => ({ ...r, applicable: false }))
    selected.value = new Set()
    await nextTick()
    expect(w.find('.mass-bar').exists()).toBe(false)
    expect(head().exists(), 'колонки выбора нет').toBe(false)
    expect(w.find('[data-testid^="t7b-check-"]').exists()).toBe(false)
    expect(w.text(), 'данные таблицы не задеты').toContain('Строка 2')
  })

  it('без selectedKeys колонки выбора нет', () => {
    const w = mount(AppTable, { props: { value: rows(2), tableTestid: 't6' },
      slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
    expect(w.find('[data-testid="t6-check-1"]').exists()).toBe(false)
  })

  // таблица не распирает страницу (ui-rules-guard): прокрутка внутри — по умолчанию у
  // каждой таблицы; в jsdom ширин нет — таблица «вписывается» и течёт (замер ширины — e2e)
  it('scrollable — по умолчанию у каждой таблицы; :scrollable="false" выключает', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const table = (attrs: Record<string, unknown>, testid: string) =>
      mount(AppTable, { attrs, props: { value: rows(2), tableTestid: testid }, slots: { default: col } })
    const def = table({}, 's1')
    expect(def.find('.p-datatable').classes()).toContain('p-datatable-scrollable')
    expect(def.classes()).toContain('app-table-flow')
    expect(table({ scrollable: false }, 's2').find('.p-datatable').classes())
      .not.toContain('p-datatable-scrollable')
  })

  // «Скачать таблицу» — у каждой таблицы (ui-rules-guard), даже без блока фильтров
  it('кнопка «Скачать таблицу» есть по умолчанию; :exportable="false" скрывает', () => {
    const col = () => h(Column, { field: 'name', header: 'N' })
    const w = mount(AppTable, { props: { value: rows(2), tableTestid: 'e1' }, slots: { default: col } })
    expect(w.find('[data-testid="table-export"]').exists()).toBe(true)
    expect(w.find('[data-testid="table-export"]').text()).toContain('Скачать таблицу')
    // и таблице без фильтров — в своей строке блока
    expect(w.find('.app-table-filters [data-testid="table-export"]').exists()).toBe(true)
    const off = mount(AppTable, {
      props: { value: rows(2), tableTestid: 'e2', exportable: false }, slots: { default: col } })
    expect(off.find('[data-testid="table-export"]').exists()).toBe(false)
    expect(off.find('.app-table-filters').exists()).toBe(false)
  })

  /** клик по «Скачать таблицу» с перехватом сохранения файла (saveBlob: URL + <a download>);
   *  байты файла: blob.text() в jsdom срезает BOM — декодируем с его сохранением */
  async function downloadOf(mountFn: () => Promise<void> | void): Promise<{ name: string; content: string }> {
    // const-переменная: присваивается в коллбеке мока (CFA ts её сузил бы до never)
    const refs: { blob: Blob | null; name: string } = { blob: null, name: '' }
    const url = vi.spyOn(URL, 'createObjectURL')
      .mockImplementation((b: Blob | MediaSource) => { refs.blob = b as Blob; return 'blob:x' })
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) { refs.name = this.download })
    try {
      await mountFn()
    } finally {
      url.mockRestore(); revoke.mockRestore(); click.mockRestore()
    }
    const blob = refs.blob
    return { name: refs.name,
      content: blob ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(await blob.arrayBuffer())) : '' }
  }

  it('CSV: BOM, «;», CRLF, заголовки из колонок, кавычки с удвоением; пустое — пустой ячейкой', async () => {
    const dl = await downloadOf(async () => {
      const w = mount(AppTable, {
        props: { value: [
          { id: 1, name: 'a;b' },
          { id: 2, name: 'кот "Мурзик"' },
          { id: 3, name: null },
          { id: 4, name: ['Иванов', 'Петров'] },
          { id: 5, name: { грейд: 'B', норма: 5 } },
        ], tableTestid: 'e3' },
        slots: { default: () => [
          h(Column, { field: 'name', header: 'Имя' }),
          h(Column, { field: 'id', header: '№' }),
          // колонка без header (выбор/раскрытие) в выгрузку не попадает
          h(Column, { field: 'hidden' }),
        ] } })
      await w.find('[data-testid="table-export"]').trigger('click')
    })
    expect(dl.name).toBe(`e3-${localIsoDate(new Date())}.csv`)
    expect(dl.content.startsWith('\uFEFF')).toBe(true)
    const lines = dl.content.slice(1).split('\r\n')
    expect(lines[0]).toBe('Имя;№')
    expect(lines[1]).toBe('"a;b";1')
    expect(lines[2]).toBe('"кот ""Мурзик""";2')
    expect(lines[3]).toBe(';3')
    // массив — через « / » (без кавычек: разделитель не внутри), объект — «ключ: значение · …»
    expect(lines[4]).toBe('Иванов / Петров;4')
    expect(lines[5]).toBe('грейд: B · норма: 5;5')
  })

  it('lazy-таблица (total) выгружает всё через loadAll, а не страницу', async () => {
    const loadAll = vi.fn(async () => [{ id: 9, name: 'строка под фильтром' }])
    const dl = await downloadOf(async () => {
      const w = mount(AppTable, {
        props: { value: rows(2), total: 120, loadAll, tableTestid: 'e4' },
        slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
      await w.find('[data-testid="table-export"]').trigger('click')
    })
    expect(loadAll).toHaveBeenCalledOnce()
    expect(dl.content).toContain('строка под фильтром')
    expect(dl.name).toBe(`e4-${localIsoDate(new Date())}.csv`) // без «-page»
  })

  it('lazy-таблица без loadAll выгружает загруженные строки, имя файла с «-page»', async () => {
    const dl = await downloadOf(async () => {
      const w = mount(AppTable, {
        props: { value: rows(2), total: 120, tableTestid: 'e5' },
        slots: { default: () => h(Column, { field: 'name', header: 'N' }) } })
      await w.find('[data-testid="table-export"]').trigger('click')
    })
    expect(dl.name).toBe(`e5-page-${localIsoDate(new Date())}.csv`)
    expect(dl.content.split('\r\n')).toHaveLength(3) // заголовок + 2 строки страницы
  })
})

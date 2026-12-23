import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { APIRequestContext, Download } from '@playwright/test'
import { adminAuth, login, USERS, type Auth } from './helpers'
import { ImportsPage } from './pages/ImportsPage'
import { JobDictionariesPage } from './pages/JobDictionariesPage'
import { LayoutPage } from './pages/LayoutPage'
import { StaffListPage } from './pages/StaffListPage'

/**
 * Справочники должностей (change position-dictionaries, приказ 21.12) — путь
 * заказчика на эфемерном стеке: «Должности» — таблица с поиском и «Скачать
 * таблицу», карточка со СТАВКАМИ — наша вилка (правится независимо) с маппингом
 * на АМТ и рыночной вилкой рядом («мы vs рынок», без маппинга — честный тег);
 * создание ставки «Взять рыночную» с возвратом мира; «Должности АМТ» — коды
 * заказчика, карточка с уровнями (БЕЗ расшифровок) и рыночными вилками вкладкой,
 * строкой «Должности со ставками этого кода». Геометрия окна ставки и
 * компактность таблицы — третий тест (П.5, П.8).
 */
const SHOT_DIR = 'e2e/screenshots/job-dictionaries'

type Position = { id: number; name: string; employees: number; rates: number
  amt_codes?: { code: string; id: number }[] }
/** наша ставка: вилка + маппинг на АМТ + рыночная вилка и «мы vs рынок» рядом */
type Band = { id: number; position_id: number; position: string; grade: string; spec: string
  amt_code: string; amt_grade: string; qualification: string
  min_rub: number; avg_rub: number; max_rub: number; bonus_pct: number | null
  effective_from: string; in_use: boolean
  market: { min_rub: number; avg_rub: number; max_rub: number } | null
  vs_market: string | null }
/** рыночная вилка АМТ — только сторона АМТ */
type MarketBand = { id: number; amt_code: string; amt_grade: string; qualification: string
  min_rub: number; avg_rub: number; max_rub: number; bonus_pct: number | null
  effective_from?: string }
type Level = { id: number; level_code: string; level_title: string }
type Code = { id: number; code: string; activity: string; description_short: string; levels: Level[] }
type DictItem = { id: number; value: string; title: string }

async function get<T>(request: APIRequestContext, path: string, auth: Auth): Promise<T> {
  const resp = await request.get(path, { headers: auth })
  if (!resp.ok()) throw new Error(`GET ${path}: HTTP ${resp.status()}`)
  return (await resp.json()) as T
}

async function downloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error(`файл «${download.suggestedFilename()}» не прочитан`)
  let text = ''
  for await (const chunk of stream) text += chunk.toString('utf8')
  return text
}

/** выбор значения в PrimeVue-селекте окна ставки: открыть панель → роль option */
async function pickSelect(page: Page, testid: string, label: string) {
  await page.getByTestId(testid).click()
  await page.getByRole('option', { name: label, exact: false }).first().click()
}

/** окно целиком в границах экрана (openspec ui-rules-guard «Окно — в границах экрана») */
async function expectDialogInViewport(dialog: Locator, width: number, height: number) {
  const box = (await dialog.boundingBox())!
  expect(box, `окно открыто при ширине ${width}`).not.toBeNull()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width, `окно ставки при ${width}: не правее границы`).toBeLessThanOrEqual(width)
  expect(box.y + box.height, `окно ставки при ${width}: не ниже границы`).toBeLessThanOrEqual(height)
}

test.describe('Справочники должностей', () => {
  test.beforeAll(() => mkdirSync(SHOT_DIR, { recursive: true }))

  test('должности: поиск сужает таблицу, выгрузка отдаёт видимый набор, карточка называет ставки с рынком, код АМТ и «Сотрудников» — ссылки',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const dev = positions.find((p) => p.name === 'Разработчик бэкенд')!
      // ставки должности — наши вилки с маппингом; «Ставок» в списке — их число
      const bands = await get<Band[]>(request,
        `/api/v1/staff/company-bands?position_id=${dev.id}`, auth)
      expect(bands.length).toBeGreaterThan(1)
      expect(bands.length).toBe(dev.rates)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const amtIdByCode = new Map(codes.map((c) => [c.code, c.id]))
      const needle = 'бэкенд'
      const hits = positions.filter((p) => p.name.toLowerCase().includes(needle))

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      const layout = new LayoutPage(page)
      await dicts.openPositions()
      const links = dicts.positionLinks()
      expect(await links.count()).toBeGreaterThan(hits.length)
      await dicts.searchPositions(needle)
      await expect(links).toHaveCount(hits.length)
      await expect(page.getByTestId(`position-open-${dev.id}`)).toBeVisible()

      // «Должности АМТ» — каждый код ссылки в карточку АМТ (Q1, Н5): все видны, без «+N»;
      // коды должности — из API того же мира
      const devAmtCodes = dev.amt_codes ?? []
      expect(devAmtCodes.length).toBeGreaterThan(0)
      for (const ref of devAmtCodes) {
        await expect(page.getByTestId(`position-amt-${dev.id}-${ref.id}`)).toHaveText(ref.code)
      }

      // «Скачать таблицу» — у каждой таблицы по умолчанию (заказчик 20.12): CSV строк под фильтром
      const downloading = page.waitForEvent('download')
      await dicts.positions.getByTestId('table-export').click()
      const download = await downloading
      expect(download.suggestedFilename()).toMatch(/^positions-table-\d{4}-\d{2}-\d{2}\.csv$/)
      const lines = (await downloadText(download)).replace(/^\uFEFF/, '').split('\r\n')
      expect(lines[0]).toContain('Должность;Должности АМТ;Сотрудников;Ставок')
      const data = lines.slice(1).filter(Boolean)
      expect(data).toHaveLength(hits.length)
      for (const hit of hits) expect(data.some((line) => line.startsWith(`${hit.name};`))).toBe(true)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/positions.png` })

      // карточка должности — по названию; адрес называет должность
      await dicts.openPosition(dev.id)
      await expect(page).toHaveURL(new RegExp(`/admin/positions/${dev.id}$`))
      await expect(page.getByTestId('position-card-title')).toHaveText(dev.name)
      await expect(page.getByTestId('position-card-meta')).toContainText(`Ставок: ${dev.rates}`)
      const card = dicts.positionCard
      const bandTable = card.getByTestId('position-bands')
      // ставки — наша вилка и рыночная рядом (приказ 21.12)
      await expect(bandTable).toContainText('Наша вилка')
      await expect(bandTable).toContainText('Рынок АМТ')
      await expect(bandTable).toContainText('Мы vs рынок')
      await expect(bandTable).toContainText('Вилка сотрудника')
      for (const grade of new Set(bands.map((b) => b.grade))) await expect(bandTable).toContainText(grade)
      await expect(bandTable.locator('[data-testid^="band-range-"]')).toHaveCount(bands.length)
      // вилку сотрудника получает первая ставка пары должность × грейд — по одной на грейд
      await expect(bandTable.locator('[data-testid^="band-in-use-"]'))
        .toHaveCount(new Set(bands.map((b) => b.grade)).size)
      expect(bands.filter((b) => b.in_use).length).toBe(new Set(bands.map((b) => b.grade)).size)
      // «мы vs рынок» — тег у каждой ставки с маппингом: equal → «в рынке»
      const mapped = bands.filter((b) => b.vs_market)
      for (const b of mapped.slice(0, 3)) {
        await expect(bandTable.getByTestId(`band-vs-${b.id}`))
          .toHaveText(b.vs_market === 'equal' ? 'в рынке'
            : b.vs_market === 'above' ? 'выше рынка' : 'ниже рынка')
      }
      // без маппинга — честный тег «нет маппинга» и прочерк рынка (не пустота)
      for (const b of bands.filter((x) => !x.amt_code).slice(0, 2)) {
        await expect(bandTable.getByTestId(`band-no-mapping-${b.id}`)).toHaveText('нет маппинга')
        await expect(bandTable.getByTestId(`band-market-none-${b.id}`)).toHaveText('—')
      }
      // «АМТ» — код (ссылка), уровень и квалификация одной колонкой; отдельных «Код АМТ»/«Грейд АМТ» нет
      for (const head of ['АМТ']) await expect(bandTable).toContainText(head)
      await expect(bandTable).not.toContainText('Грейд АМТ')
      // фильтры ставок — селекты в блоке фильтров (Т2): выбрал → строк меньше, снял → вернулись
      const grade = bands[0]!.grade
      await dicts.bandGradeFilter().click()
      await page.getByRole('option', { name: grade }).click()
      await expect(bandTable.locator('[data-testid^="band-range-"]'))
        .toHaveCount(bands.filter((b) => b.grade === grade).length)
      await dicts.bandGradeFilter().hover()
      await dicts.bandGradeFilter().locator('.p-select-clear-icon').click()
      await expect(bandTable.locator('[data-testid^="band-range-"]')).toHaveCount(bands.length)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/position-card.png` })

      // код АМТ ставки — ссылка в карточку должности АМТ (Н5)
      const linkedBand = bands.find((b) => b.amt_code && amtIdByCode.has(b.amt_code))!
      await dicts.bandAmtCodeLink(linkedBand.id).click()
      await expect(page).toHaveURL(new RegExp(`/admin/amt/${amtIdByCode.get(linkedBand.amt_code)}$`))
      await expect(page.getByTestId('amt-card-title')).toContainText(linkedBand.amt_code)

      // назад в карточку должности (история), затем к списку — крошкой-родителем
      await page.goBack()
      await expect(dicts.positionCard).toBeVisible()
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/admin\/positions$/)
      await expect(dicts.positions).toBeVisible()
      await expect(links).toHaveCount(hits.length)

      // «Сотрудников» — число-ссылка на список сотрудников с фильтром должности (П.7):
      // фильтр — селект в блоке фильтров, предвыбран из адреса; снимается крестиком
      await dicts.employeesLink(dev.id).click()
      await expect(page).toHaveURL(new RegExp(`/staff\\?position=${dev.id}$`))
      const staff = new StaffListPage(page)
      await expect(staff.positionFilter).toContainText(dev.name)
      await staff.clearPositionFilter()
      await expect(page).toHaveURL(/\/staff$/)

      // окно новой ставки — из справочников (грейд — Select, не текст); отмена ничего не создаёт
      await dicts.openPositions()
      await dicts.openPosition(dev.id)
      await dicts.openBandDialog()
      await expect(dicts.bandDialog).toContainText(`Новая ставка — ${dev.name}`)
      await expect(page.getByTestId('band-grade-select')).toBeVisible()
      await page.getByTestId('band-cancel').click()
      await expect(dicts.bandDialog).toBeHidden()
      const after = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      expect(after.find((p) => p.id === dev.id)).toEqual(dev)

      // возврат крошкой-родителем: карточка открыта из непрофильтрованного списка
      // нового визита — «тот же список с фильтрами» здесь не обещан, ищем строку должности
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/admin\/positions$/)
      await expect(dicts.positions).toBeVisible()
      await expect(page.getByTestId(`position-open-${dev.id}`)).toBeVisible()
    })

  test('создание ставки «Взять рыночную»: наша вилка = рыночная «один в один», в таблице — с рынком; мир возвращён',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const dev = positions.find((p) => p.name === 'Разработчик бэкенд')!
      const before = await get<Band[]>(request,
        `/api/v1/staff/company-bands?position_id=${dev.id}`, auth)
      const grades = await get<DictItem[]>(request, '/api/v1/dictionaries/grade/items', auth)
      // грейд должности, у которого ставки ещё нет (мир растёт без конфликтов)
      const freeGrade = grades.find((g) => !before.some((b) => b.grade === g.value)) ?? grades[0]!
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const code = codes.find((c) => c.code === '79.315') ?? codes[0]!
      const marketBands = await get<MarketBand[]>(request,
        `/api/v1/staff/amt/bands?amt_code=${encodeURIComponent(code.code)}`, auth)
      expect(marketBands.length).toBeGreaterThan(0)
      const market = marketBands[0]!

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      await dicts.openPositions()
      await dicts.openPosition(dev.id)
      await dicts.openBandDialog()
      // справочные поля — выбором из словарей (Ф3), не текстом
      await pickSelect(page, 'band-grade-select', freeGrade.value)
      await pickSelect(page, 'band-amt-code-select', code.code)
      await pickSelect(page, 'band-amt-grade-select', market.amt_grade)
      await pickSelect(page, 'band-qualification-select', market.qualification)
      // рыночная вилка тройки показана — «совпадает один в один» одним нажатием
      await expect(page.getByTestId('band-market-line')).toContainText('Рынок:')
      await page.getByTestId('band-take-market').click()
      // InputNumber печатает с разрядами («712 525»), сырое число — в aria-valuenow
      await expect(page.getByTestId('band-min-input').locator('input')).toHaveAttribute('aria-valuenow', String(market.min_rub))
      await expect(page.getByTestId('band-avg-input').locator('input')).toHaveAttribute('aria-valuenow', String(market.avg_rub))
      await expect(page.getByTestId('band-max-input').locator('input')).toHaveAttribute('aria-valuenow', String(market.max_rub))
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/band-take-market.png` })
      await page.getByTestId('band-submit').click()
      await expect(dicts.bandDialog).toBeHidden()

      // ставка появилась: вилка = рыночная, «мы vs рынок» — «в рынке»
      let createdId: number | null = null
      try {
        const after = await get<Band[]>(request,
          `/api/v1/staff/company-bands?position_id=${dev.id}`, auth)
        const created = after.find((b) => !before.some((old) => old.id === b.id))
        expect(created, 'ставка создана').toBeDefined()
        createdId = created!.id
        expect(created!.grade).toBe(freeGrade.value)
        expect(created!.min_rub).toBe(market.min_rub)
        expect(created!.avg_rub).toBe(market.avg_rub)
        expect(created!.max_rub).toBe(market.max_rub)
        expect(created!.vs_market).toBe('equal')
        expect(created!.amt_code).toBe(code.code)
        // в таблице карточки — с рынком и тегом «в рынке»
        const bandTable = dicts.positionCard.getByTestId('position-bands')
        await expect(bandTable.getByTestId(`band-range-${created!.id}`)).toBeVisible()
        await expect(bandTable.getByTestId(`band-vs-${created!.id}`)).toHaveText('в рынке')
        await expect(bandTable.getByTestId(`band-market-${created!.id}`)).toContainText(String(market.min_rub).slice(0, 3))
      } finally {
        // мир возвращается: спек в любой компании не оставляет ставку (409 на повторе)
        if (createdId) await request.delete(`/api/v1/staff/company-bands/${createdId}`, { headers: auth })
      }
    })

  test('должности АМТ: уровни без расшифровок, рыночные вилки вкладкой, должности со ставками кода',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const allBands = await get<MarketBand[]>(request, '/api/v1/staff/amt/bands', auth)
      const bandsOf = (c: Code) => allBands.filter((b) => b.amt_code === c.code)
      const companyBands = await get<Band[]>(request, '/api/v1/staff/company-bands', auth)
      // код с не одним уровнем и ставками — если мир позволяет
      const candidates = codes.filter((c) => c.levels.length > 1)
      const code = candidates.find((c) => c.code === '79.1' && bandsOf(c).length > 0)
        ?? candidates.find((c) => bandsOf(c).length > 0) ?? candidates[0]!
      // поиск покрывает все текстовые колонки (Т2): код, направление, краткое описание
      const needle = code.code.toLowerCase()
      const hits = codes.filter((c) => c.code.toLowerCase().includes(needle)
        || c.activity.toLowerCase().includes(needle)
        || c.description_short.toLowerCase().includes(needle))

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      const layout = new LayoutPage(page)
      await dicts.openAmt()
      const links = dicts.codeLinks()
      expect(await links.count()).toBeGreaterThan(hits.length)
      await dicts.searchAmt(code.code)
      await expect(links).toHaveCount(hits.length)
      await expect(page.getByTestId(`amt-open-${code.id}`)).toBeVisible()
      // справочник заполняется файлом — ссылка ведёт на страницу направления импорта
      await expect(page.getByTestId('amt-import-link')).toHaveAttribute('href', /#\/imports\/amt$/)
      // у направления есть шаблон (К5): страница «Справочник должностей АМТ» даёт файл
      await page.goto('/#/imports/amt')
      await expect(page.getByTestId('import-staff-template')).toBeVisible()
      // страница направления открывалась полной навигацией — список справочника смонтирован
      // заново, поиск вводится снова
      await dicts.openAmt()
      await dicts.searchAmt(code.code)
      await expect(links).toHaveCount(hits.length)
      // «Должностей» — число-ссылка на список должностей с фильтром АМТ (Q2, Т5):
      // селект там предвыбран из адреса, снимается крестиком
      await dicts.openAmt()
      await dicts.amtPositionsLink(code.id).click()
      await expect(page).toHaveURL(new RegExp(`/admin/positions\\?amt=${code.id}$`))
      await expect(dicts.positionsAmtFilter()).toContainText(code.code)
      await dicts.positionsAmtFilter().hover()
      await dicts.positionsAmtFilter().locator('.p-select-clear-icon').click()
      await expect(page).toHaveURL(/\/admin\/positions$/)
      await dicts.openAmt()
      // поездка в другой раздел снимает поиск (он — состояние списка, не адрес):
      // вводим снова
      await dicts.searchAmt(code.code)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt.png` })

      // карточка кода: адрес называет код, уровни — по этой должности
      await dicts.openCode(code.id)
      await expect(page).toHaveURL(new RegExp(`/admin/amt/${code.id}$`))
      // возврат крошкой из карточки — поиск списка на месте (список в KeepAlive);
      // проверяется до обновления страницы ниже: оно снимает состояние списка
      await layout.goBackToParent()
      await expect(links).toHaveCount(hits.length)
      await dicts.openCode(code.id)
      await expect(page).toHaveURL(new RegExp(`/admin/amt/${code.id}$`))
      await expect(page.getByTestId('amt-card-title')).toContainText(code.code)
      const levelTable = dicts.amtCard.getByTestId('amt-levels')
      for (const l of code.levels) await expect(levelTable).toContainText(l.level_title)
      // уровни правятся вручную (change amt-manual-edit, заказчик 23.12: «должна быть
      // возможность редактировать вручную после импорта»): у каждой строки «Изменить» и
      // «Удалить» (Т4 — значками в колонке «Действия»), над таблицей — «Добавить уровень»;
      // расшифровок нет (В.6)
      await expect(levelTable.locator('[data-testid^="amt-level-edit-"]')).toHaveCount(code.levels.length)
      await expect(levelTable.locator('[data-testid^="amt-level-remove-"]')).toHaveCount(code.levels.length)
      await expect(dicts.amtCard.getByTestId('amt-level-add')).toBeVisible()
      // пояснение: уровни правятся здесь, следующий импорт назовёт ручные правки
      await expect(page.getByTestId('amt-levels-note')).toContainText('следующий импорт покажет')
      await expect(page.getByTestId('amt-levels-import-link')).toHaveAttribute('href', /#\/imports\/amt$/)
      await expect(levelTable).not.toContainText('Расшифровка')

      // ссылка гида открытой карточкой меняет только ?tab= (компонент не перемонтируется) —
      // вкладку переключает адрес (проход по гайду 23.12: шаг с ?tab=market оставался на «Уровнях»)
      await page.goto(`#/admin/amt/${code.id}?tab=market`)
      await expect(dicts.marketTable()).toBeVisible()
      await expect(levelTable).toBeHidden()
      await page.goto(`#/admin/amt/${code.id}`)
      await expect(levelTable).toBeVisible()
      await expect(dicts.marketTable()).toBeHidden()

      // рыночные вилки — вкладкой (Т1): вилки кода из импорта «Вилки АМТ» или вручную
      const codeBands = bandsOf(code)
      await dicts.openMarketTab()
      const marketTable = dicts.marketTable()
      // вкладка в адресе — переживает обновление страницы
      expect(page.url()).toContain('tab=market')
      await page.reload()
      await expect(marketTable).toBeVisible()
      await expect(marketTable).toContainText('Квалификация')
      await expect(marketTable).toContainText('Премия %')
      await expect(marketTable.locator('[data-testid^="amt-market-range-"]')).toHaveCount(codeBands.length)
      // вилки правятся вручную (change amt-manual-edit): действия у каждой строки, «Добавить»
      await expect(marketTable.locator('[data-testid^="amt-market-edit-"]')).toHaveCount(codeBands.length)
      await expect(marketTable.locator('[data-testid^="amt-market-remove-"]')).toHaveCount(codeBands.length)
      await expect(dicts.amtCard.getByTestId('amt-market-add')).toBeVisible()
      // пояснение «Вилки загружаются импортом» — ссылкой на направление импорта
      await expect(page.getByTestId('amt-market-import-link'))
        .toHaveAttribute('href', /#\/imports\/amt-bands$/)
      await expect(page.getByTestId('amt-market-note')).toContainText('следующий импорт покажет')
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt-market.png` })

      // «Должности со ставками этого кода» — по зарплатному праву; сумм вилки нет
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const posIdByName = new Map(positions.map((p) => [p.name, p.id] as const))
      const linked = companyBands.filter((b) => b.amt_code === code.code)
      if (linked.length === 0) {
        await expect(page.getByTestId('amt-card-no-bands')).toBeVisible()
      } else {
        const note = dicts.bandsNote()
        await expect(note).toContainText('Должности со ставками этого кода')
        for (const name of [...new Set(linked.map((b) => b.position))]) {
          const id = posIdByName.get(name)
          expect(id, `должность «${name}» есть в справочнике должностей`).toBeDefined()
          await expect(note.getByTestId(`amt-band-position-${id}`)).toBeVisible()
        }
        for (const g of [...new Set(linked.map((b) => b.grade))]) await expect(note).toContainText(g)
        await expect(note).not.toContainText(String(linked[0]!.min_rub))
        // вторая видимая таблица в карточку не добавлена
        expect(await dicts.amtCard.locator('.p-datatable:visible').count()).toBe(1)
      }

      // возврат — к списку, откуда пришёл (крошка-родитель)
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/admin\/amt$/)
      await expect(dicts.amt).toBeVisible()
      await expect(links.first()).toBeVisible()
    })

  test('крошка-родитель после смены адреса браузером (диплинк открытой вкладкой, крошку до этого не трогали) ведёт к списку, а не назад в карточку',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const code = codes[0]!
      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      const layout = new LayoutPage(page)
      await dicts.openAmt()
      await dicts.openCode(code.id)
      // адрес сменил браузер (ссылка гида открытой вкладкой): под новой записью истории —
      // карточка, а «откуда» в ней росчерком роутера — список; крошку ещё не нажимали —
      // слежка за чужими записями подключена при создании роутера (useBack)
      await page.goto(`#/admin/amt/${code.id}?tab=market`)
      await expect(dicts.marketTable()).toBeVisible()
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/admin\/amt$/)
      await expect(dicts.amt).toBeVisible()
    })

  /** загрузить файл в мастер импорта типа на странице типа: черновик открывается (id пакета) */
  async function uploadToImport(page: Page, type: 'amt' | 'amt-bands', name: string, buffer: Buffer): Promise<number> {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST'
        && r.url().includes(`/imports/${type}/preview`)),
      page.locator('[data-testid="import-upload"] input[type="file"]')
        .setInputFiles({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer }),
    ])
    expect(response.status(), `preview ${type}: ${await response.text()}`).toBe(200)
    const { batch_id } = (await response.json()) as { batch_id: number }
    await expect(page).toHaveURL(new RegExp(`/imports/${type}/${batch_id}$`))
    return batch_id
  }

  /** «Шаблон с данными» типа импорта — снимок того, что уже в системе (байты xlsx) */
  async function systemSnapshot(request: APIRequestContext, auth: Auth, type: 'amt' | 'amt-bands'): Promise<Buffer> {
    const resp = await request.get(`/api/v1/imports/${type}/template?filled=1`, { headers: auth })
    expect(resp.status(), `шаблон с данными ${type}`).toBe(200)
    return resp.body()
  }

  // --- ручная правка → прежний файл → обзор импорта называет ручную правку (change
  //     amt-manual-edit, заказчик 23.12: «при следующем импорте должно быть показано диф,
  //     на что это повлияет в случае импорта»). Файл — «Шаблон с данными», снятый ДО правки:
  //     это прежнее состояние системы, тот же файл, что его сеял ---

  test('ручная правка уровня → прежний файл: обзор «обновится · заменится файлом» → применение возвращает файл',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const snapshot = await systemSnapshot(request, auth, 'amt')
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const code = codes.find((c) => c.levels.some((l) => l.level_title))!
      const level = code.levels.find((l) => l.level_title)!
      const key = `${code.code}/${level.level_code}`
      const MANUAL = `Правлено руками ${Date.now()}`

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      const imports = new ImportsPage(page)
      try {
        await dicts.openAmt()
        await dicts.searchAmt(code.code)
        await dicts.openCode(code.id)
        // правка вручную: карандаш строки → окно уровня → название → «Сохранить»
        await dicts.levelsTable().getByTestId(`amt-level-edit-${level.id}`).click()
        await dicts.levelDialog.waitFor()
        // код уровня — ключ: поле закрыто (на него ссылаются вилки и наши ставки)
        await expect(dicts.levelDialog.getByTestId('amt-level-code-input')).toBeDisabled()
        await dicts.levelDialog.getByTestId('amt-level-title-input').fill(MANUAL)
        await dicts.levelDialog.getByTestId('amt-level-submit').click()
        await expect(dicts.levelDialog).toBeHidden()
        await expect(dicts.levelsTable()).toContainText(MANUAL)

        // прежний файл — через мастер импорта: ступень «Что изменится» называет правку
        await imports.open('amt')
        await uploadToImport(page, 'amt', 'amt-snapshot.xlsx', snapshot)
        await imports.toReview()
        const table = page.getByTestId('dict-changes-table')
        // менялась одна запись — и обновится одна: остальные «не изменится»
        await expect(page.getByTestId('dict-changes-summary')).toContainText('обновится: 1')
        await expect(page.getByTestId(`dict-changes-action-${key}`)).toHaveText('обновится')
        await expect(table).toContainText(`Название: ${MANUAL} → ${level.level_title}`)
        // ручная правка помечена; запись — ссылка в карточку должности АМТ (Н5)
        await expect(page.getByTestId(`dict-changes-manual-${key}`)).toHaveText('заменится файлом')
        await expect(page.getByTestId(`dict-changes-link-${key}`))
          .toHaveAttribute('href', new RegExp(`#/admin/amt/${code.id}$`))
        await expect(page.getByTestId('dict-changes-summary')).toContainText('ручные правки в ')
        await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt-manual-diff.png` })

        // применение заменяет ручное значение файлом — в системе и в карточке
        const applied = await imports.apply()
        expect((await applied.response())?.status(), 'применение пакета').toBe(200)
        const after = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
        expect(after.find((c) => c.id === code.id)!.levels.find((l) => l.id === level.id)!.level_title)
          .toBe(level.level_title)
        await dicts.openAmt()
        await dicts.searchAmt(code.code)
        await dicts.openCode(code.id)
        await expect(dicts.levelsTable()).toContainText(level.level_title)
        await expect(dicts.levelsTable()).not.toContainText(MANUAL)
      } finally {
        // спек в любой компании не оставляет ручную правку (упавшее применение и т.п.)
        const now = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
        if (now.find((c) => c.id === code.id)!.levels.find((l) => l.id === level.id)!.level_title === MANUAL) {
          await request.patch(`/api/v1/staff/amt/levels/${level.id}`, { headers: auth, data: { level_title: level.level_title } })
        }
      }
    })

  test('ручная сумма рыночной вилки → прежний файл: обзор называет «Min: было → станет» с пометкой ручной правки',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const snapshot = await systemSnapshot(request, auth, 'amt-bands')
      const bands = await get<MarketBand[]>(request, '/api/v1/staff/amt/bands', auth)
      const band = bands.find((b) => b.min_rub > 1000) ?? bands[0]!
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const code = codes.find((c) => c.code === band.amt_code)!
      const key = `${band.amt_code}/${band.amt_grade}/${band.qualification}`
      const MANUAL_MIN = band.min_rub > 1000 ? band.min_rub - 1000 : band.min_rub + 1000
      const digits = (s: string) => s.replace(/\D/g, '')
      let batchId: number | null = null

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      const imports = new ImportsPage(page)
      try {
        await dicts.openAmt()
        await dicts.searchAmt(code.code)
        await dicts.openCode(code.id)
        await dicts.openMarketTab()
        // правка вручную: карандаш строки → окно вилки → минимум → «Сохранить»
        await dicts.marketTable().getByTestId(`amt-market-edit-${band.id}`).click()
        await dicts.marketDialog.waitFor()
        // ключ вилки (уровень, квалификация) закрыт: правятся суммы и премия
        await expect(dicts.marketDialog.getByTestId('market-band-grade-select').getByRole('combobox'))
          .toHaveAttribute('aria-disabled', 'true')
        const minInput = dicts.marketDialog.getByTestId('market-band-min-input').locator('input')
        await minInput.fill(String(MANUAL_MIN))
        await minInput.press('Tab')
        await expect(minInput).toHaveAttribute('aria-valuenow', String(MANUAL_MIN))
        await dicts.marketDialog.getByTestId('market-band-submit').click()
        await expect(dicts.marketDialog).toBeHidden()
        const edited = (await get<MarketBand[]>(request, '/api/v1/staff/amt/bands', auth))
          .find((b) => b.id === band.id)!
        expect(edited.min_rub, 'сумма сохранена руками').toBe(MANUAL_MIN)
        expect(edited.effective_from, 'дата «действует с» не правится').toBe(band.effective_from)

        // прежний файл вилок — обзор называет ручной минимум; пакет НЕ применяется
        // (применение подвинуло бы дату вилки — мир возвращаем правкой суммы)
        await imports.open('amt-bands')
        batchId = await uploadToImport(page, 'amt-bands', 'amt-bands-snapshot.xlsx', snapshot)
        await imports.toReview()
        const table = page.getByTestId('dict-changes-table')
        // «Шаблон с данными» снят до правки: отличается только ручная вилка (23.12: шаблон писал
        // премию процентами, разбор читал коэффициентом — «обновится» выходили все 56)
        await expect(page.getByTestId('dict-changes-summary')).toContainText('обновится: 1')
        await expect(page.getByTestId(`dict-changes-action-${key}`)).toHaveText('обновится')
        const row = table.locator('tr', { has: page.getByTestId(`dict-changes-action-${key}`) })
        await expect(row).toContainText('Min')
        // «Min: ручное → из файла» — по цифрам (разделители разрядов у браузера свои)
        expect(digits(await row.innerText()), 'Min: ручное → из файла')
          .toContain(`${MANUAL_MIN}${band.min_rub}`)
        await expect(page.getByTestId(`dict-changes-manual-${key}`)).toHaveText('заменится файлом')
        await expect(page.getByTestId('dict-changes-summary')).toContainText('ручные правки в ')
        await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt-bands-manual-diff.png` })
      } finally {
        if (batchId) await request.delete(`/api/v1/imports/${batchId}`, { headers: auth })
        await request.patch(`/api/v1/staff/amt/bands/${band.id}`, { headers: auth, data: { min_rub: band.min_rub } })
      }
    })

  test('новая рыночная вилка с датой «действует с» из окна: запрос несёт дату, строка — с ней; удаление возвращает мир',
    async ({ page, request }) => {
      // заказчик 23.12 (приёмка): «на сохранении вилки я словил ошибку» — аудит не переваривал
      // дату из окна; путь «окно → запрос с датой» до этого не ходил ни один тест
      const auth = await adminAuth(request)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const code = codes.find((c) => c.code === '79.315')!
      expect(code.levels.map((l) => l.level_code)).toContain('с3')
      const QUAL = 'Проверочная e2e'
      const DAY = '2026-12-23'
      const mine = async () => (await get<MarketBand[]>(request, '/api/v1/staff/amt/bands', auth))
        .filter((b) => b.amt_code === code.code && b.qualification === QUAL)
      expect(await mine(), 'мир до спека без такой вилки').toHaveLength(0)

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      try {
        await dicts.openAmt()
        await dicts.searchAmt(code.code)
        await dicts.openCode(code.id)
        await dicts.openMarketTab()
        await dicts.amtCard.getByTestId('amt-market-add').click()
        await dicts.marketDialog.waitFor()
        await expect(dicts.marketDialog.getByTestId('market-band-dicts-loading')).toHaveCount(0)
        await dicts.marketDialog.getByTestId('market-band-grade-select').click()
        await page.getByRole('option', { name: /^с3/ }).click()
        const qual = dicts.marketDialog.getByTestId('market-band-qualification-select').getByRole('combobox')
        await qual.click()
        await qual.fill(QUAL)
        await qual.press('Enter')
        await page.keyboard.press('Escape')
        for (const [tid, value] of [['market-band-min-input', '300000'], ['market-band-avg-input', '400000'],
          ['market-band-max-input', '500000']] as const) {
          const input = dicts.marketDialog.getByTestId(tid).locator('input')
          await input.fill(value)
          await input.press('Tab')
        }
        // дата «действует с»: ввод в поле календаря; открытую панель закрывает Escape
        const from = dicts.marketDialog.getByTestId('market-band-from-input').locator('input')
        await from.fill(DAY)
        await from.press('Escape')
        await expect(page.locator('.p-datepicker-panel')).toHaveCount(0)
        const [created] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/staff/amt/bands')),
          dicts.marketDialog.getByTestId('market-band-submit').click(),
        ])
        expect(created.status(), 'вилка с датой сохранена').toBe(201)
        expect(created.request().postDataJSON()).toMatchObject({
          amt_code: code.code, amt_grade: 'с3', qualification: QUAL, effective_from: DAY })
        await expect(dicts.marketDialog).toBeHidden()
        const saved = (await mine())[0]
        expect(saved?.effective_from).toBe(DAY)
        const row = dicts.marketTable().locator('tr', { has: page.getByTestId(`amt-market-edit-${saved!.id}`) })
        await expect(row).toContainText(QUAL)
        await expect(row).toContainText('23.12.2026')

        // удаление — модалкой с воздействием; строка уходит
        await row.getByTestId(`amt-market-remove-${saved!.id}`).click()
        const confirm = page.getByRole('dialog').filter({ has: page.locator('.confirm-message') }).last()
        await expect(confirm).toContainText('Удалить рыночную вилку?')
        const [removed] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === 'DELETE'
            && r.url().includes(`/staff/amt/bands/${saved!.id}`)),
          confirm.getByRole('button', { name: 'Удалить', exact: true }).click(),
        ])
        expect(removed.status()).toBe(200)
        await expect(row).toHaveCount(0)
      } finally {
        // спек в любой компании не оставляет вилку в мире
        for (const b of await mine()) await request.delete(`/api/v1/staff/amt/bands/${b.id}`, { headers: auth })
      }
    })

  test('окно ставки — в границах экрана при 390 и 1280; колонка «Должность» — не шире 45 % (П.5, П.8)',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const longest = positions.reduce((a, b) => (b.name.length > a.name.length ? b : a))
      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)

      // компактная таблица (спека: 1280 и 1440): «Должность» ≤ 45 % таблицы, длинное
      // название усекается многоточием, полное — в подсказке
      for (const width of [1280, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await dicts.openPositions()
        const tableBox = (await dicts.positions.locator('table').first().boundingBox())!
        const colBox = (await dicts.positions.getByRole('columnheader', { name: 'Должность' }).boundingBox())!
        expect(colBox.width, `колонка «Должность» при ширине ${width}`).toBeLessThanOrEqual(tableBox.width * 0.45)
        // должностей в мире больше страницы (50): самая длинная может быть не на первой —
        // поиск оставляет её одну (e2e 20.12: «строк: 90», ссылка ждалась минуту)
        await dicts.searchPositions(longest.name)
        const nameLink = page.getByTestId(`position-open-${longest.id}`)
        await nameLink.waitFor()
        expect(await nameLink.getAttribute('title'), 'полное название — в подсказке').toBe(longest.name)
        expect(await nameLink.evaluate((el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth),
          `название усекается многоточием при ширине ${width}`).toBe(true)
      }

      // окно ставки целиком в границах экрана: на 1280 и на телефоне 390
      await page.setViewportSize({ width: 1280, height: 900 })
      await dicts.openPosition(longest.id)
      await dicts.openBandDialog()
      await expectDialogInViewport(dicts.bandDialog, 1280, 900)
      await page.setViewportSize({ width: 390, height: 844 })
      await expectDialogInViewport(dicts.bandDialog, 390, 844)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/band-dialog-390.png` })
      // пары полей сложились в колонку: поля идут одно под другим
      const minBox = (await page.getByTestId('band-min-input').boundingBox())!
      const avgBox = (await page.getByTestId('band-avg-input').boundingBox())!
      expect(avgBox.y, 'пары полей перенеслись в колонку на 390').toBeGreaterThan(minBox.y + minBox.height - 1)
      await page.getByTestId('band-cancel').click()
      await expect(dicts.bandDialog).toBeHidden()
    })
})

import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { APIRequestContext, Download } from '@playwright/test'
import { adminAuth, login, USERS, type Auth } from './helpers'
import { JobDictionariesPage } from './pages/JobDictionariesPage'
import { LayoutPage } from './pages/LayoutPage'
import { StaffListPage } from './pages/StaffListPage'

/**
 * Справочники должностей (change position-dictionaries) — путь заказчика на эфемерном
 * стеке: «Должности» — таблица с поиском и «Скачать таблицу», карточка со ставками
 * (вилка, премия, «Вилка сотрудника»), перекрёстные ссылки (код АМТ → карточка АМТ,
 * «Сотрудников» → список сотрудников с фильтром); «Должности АМТ» — коды заказчика,
 * карточка с уровнями (у каждой строки действие), расшифровкой и строкой «Должности
 * со ставками этого кода». Мир не меняется: диалоги закрываются отменой. Ожидания —
 * из API того же мира (справочник на стене — файл-справочник заказчика, его загружает
 * сид). Геометрия окна ставки и компактность таблицы — третий тест (П.5, П.8).
 */
const SHOT_DIR = 'e2e/screenshots/job-dictionaries'

type Position = { id: number; name: string; employees: number; rates: number
  amt_codes?: { code: string; id: number }[] }
type Band = { id: number; grade: string; amt_code: string; position_name: string; min_rub: number; in_use: boolean }
type Level = { id: number; level_code: string; level_title: string }
type Code = { id: number; code: string; activity: string; levels: Level[] }
type GlossaryRow = { id: number; code: string; kind: string; title: string; description: string }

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

  test('должности: поиск сужает таблицу, выгрузка отдаёт видимый набор, карточка называет ставки, код АМТ и «Сотрудников» — ссылки',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const dev = positions.find((p) => p.name === 'Разработчик бэкенд')!
      const bands = await get<Band[]>(request,
        `/api/v1/staff/amt/bands?position_name=${encodeURIComponent(dev.name)}`, auth)
      // ставки должности — из файла-справочника; «Ставок» в списке — их число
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
      await expect(bandTable).toContainText('Премия %')
      await expect(bandTable).toContainText('Вилка сотрудника')
      for (const grade of new Set(bands.map((b) => b.grade))) await expect(bandTable).toContainText(grade)
      await expect(bandTable.locator('[data-testid^="band-range-"]')).toHaveCount(bands.length)
      // вилку сотрудника получает первая ставка пары должность × грейд — по одной на грейд
      await expect(bandTable.locator('[data-testid^="band-in-use-"]'))
        .toHaveCount(new Set(bands.map((b) => b.grade)).size)
      expect(bands.filter((b) => b.in_use).length).toBe(new Set(bands.map((b) => b.grade)).size)
      // «АМТ» — код и грейд одной колонкой («79.315 · с3»); «Код АМТ»/«Грейд АМТ» отдельными нет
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

      // код АМТ ставки — ссылка в карточку должности АМТ (приёмка 20.12, П.6)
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

  test('должности АМТ: коды заказчика, карточка с уровнями и расшифровкой, должности со ставками кода',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const glossary = await get<GlossaryRow[]>(request, '/api/v1/staff/amt/levels', auth)
      const hasGlossary = (code: string) => glossary.some((g) => g.code === code)
      const allBands = await get<Band[]>(request, '/api/v1/staff/amt/bands', auth)
      const bandsOf = (c: Code) => allBands.filter((b) => b.amt_code === c.code)
      // код с не одним уровнем, расшифровкой и ставками — если мир позволяет
      const candidates = codes.filter((c) => c.levels.length > 1
        && c.levels.some((l) => hasGlossary(l.level_code)))
      const code = candidates.find((c) => c.code === '79.1' && bandsOf(c).length > 0)
        ?? candidates.find((c) => bandsOf(c).length > 0) ?? candidates[0]!
      const level = code.levels.find((l) => hasGlossary(l.level_code))!
      const row = glossary.find((g) => g.code === level.level_code)!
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
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt.png` })

      // карточка кода: адрес называет код, уровни — по этой должности
      await dicts.openCode(code.id)
      await expect(page).toHaveURL(new RegExp(`/admin/amt/${code.id}$`))
      await expect(page.getByTestId('amt-card-title')).toContainText(code.code)
      const levelTable = dicts.amtCard.getByTestId('amt-levels')
      for (const l of code.levels) await expect(levelTable).toContainText(l.level_title)
      // у каждой строки уровня ровно одно действие (приёмка 20.12, П.9): «Расшифровка» —
      // у уровня со строкой глоссария, «Добавить расшифровку» — без неё
      const withGlossary = code.levels.filter((l) => hasGlossary(l.level_code)).length
      await expect(levelTable.locator('[data-testid^="amt-level-edit-"]')).toHaveCount(withGlossary)
      await expect(levelTable.locator('[data-testid^="amt-level-add-"]'))
        .toHaveCount(code.levels.length - withGlossary)

      // «Добавить расшифровку» — окно создания; отмена мир не меняет
      const addable = code.levels.find((l) => !hasGlossary(l.level_code))
      if (addable) {
        await dicts.openLevelAdd(addable.id)
        await expect(dicts.levelDialog).toContainText(`Новая расшифровка уровня ${addable.level_code}`)
        await expect(page.getByTestId('amt-level-kind-select')).toBeVisible()
        await page.getByTestId('amt-level-cancel').click()
        await expect(dicts.levelDialog).toBeHidden()
        expect(await get<GlossaryRow[]>(request, '/api/v1/staff/amt/levels', auth)).toEqual(glossary)
      }

      // «Должности со ставками этого кода» — по зарплатному праву (П.6); сумм вилки нет
      const codeBands = bandsOf(code)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const posIdByName = new Map(positions.map((p) => [p.name, p.id] as const))
      if (codeBands.length === 0) {
        await expect(page.getByTestId('amt-card-no-bands')).toBeVisible()
      } else {
        const note = dicts.bandsNote()
        await expect(note).toContainText('Должности со ставками этого кода')
        for (const name of [...new Set(codeBands.map((b) => b.position_name))]) {
          const id = posIdByName.get(name)
          expect(id, `должность «${name}» есть в справочнике должностей`).toBeDefined()
          await expect(note.getByTestId(`amt-band-position-${id}`)).toBeVisible()
        }
        for (const g of [...new Set(codeBands.map((b) => b.grade))]) await expect(note).toContainText(g)
        await expect(note).not.toContainText(String(codeBands[0]!.min_rub))
        // вторая таблица в карточку не добавлена
        expect(await dicts.amtCard.locator('.p-datatable').count()).toBe(1)
      }

      // расшифровка — поля глоссария; отмена ничего не меняет
      await dicts.openLevel(level.id)
      await expect(dicts.levelDialog).toContainText(`Расшифровка уровня ${level.level_code}`)
      await expect(page.getByTestId('amt-level-title-input')).toHaveValue(row.title)
      await expect(page.getByTestId('amt-level-description-input')).toHaveValue(row.description)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt-level.png` })
      await page.getByTestId('amt-level-cancel').click()
      await expect(dicts.levelDialog).toBeHidden()
      expect(await get<GlossaryRow[]>(request, '/api/v1/staff/amt/levels', auth)).toEqual(glossary)

      // возврат — к списку, откуда пришёл (крошка-родитель)
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/admin\/amt$/)
      await expect(dicts.amt).toBeVisible()
      await expect(links).toHaveCount(hits.length)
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

import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Download } from '@playwright/test'
import { adminAuth, login, USERS, type Auth } from './helpers'
import { JobDictionariesPage } from './pages/JobDictionariesPage'

/**
 * Справочники должностей (change position-dictionaries) — путь заказчика на эфемерном
 * стеке: «Должности» — таблица с поиском и «Скачать таблицу», карточка со ставками
 * (вилка, премия, «Вилка сотрудника»), окно ставки; «Должности АМТ» — коды заказчика,
 * карточка с уровнями и расшифровкой, ссылка на загрузку файла-справочника. Мир не
 * меняется: диалоги закрываются отменой. Ожидания — из API того же мира (справочник
 * на стене — файл-справочник заказчика, его загружает сид).
 */
const SHOT_DIR = 'e2e/screenshots/job-dictionaries'

type Position = { id: number; name: string; employees: number; rates: number }
type Band = { id: number; grade: string; in_use: boolean }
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

test.describe('Справочники должностей', () => {
  test.beforeAll(() => mkdirSync(SHOT_DIR, { recursive: true }))

  test('должности: поиск сужает таблицу, выгрузка отдаёт видимый набор, карточка называет ставки, окно ставки закрывается отменой',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const positions = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      const dev = positions.find((p) => p.name === 'Разработчик бэкенд')!
      const bands = await get<Band[]>(request,
        `/api/v1/staff/amt/bands?position_name=${encodeURIComponent(dev.name)}`, auth)
      // ставки должности — из файла-справочника; «Ставок» в списке — их число
      expect(bands.length).toBeGreaterThan(1)
      expect(bands.length).toBe(dev.rates)
      const needle = 'бэкенд'
      const hits = positions.filter((p) => p.name.toLowerCase().includes(needle))

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      await dicts.openPositions()
      const links = dicts.positionLinks()
      expect(await links.count()).toBeGreaterThan(hits.length)
      await dicts.searchPositions(needle)
      await expect(links).toHaveCount(hits.length)
      await expect(page.getByTestId(`position-open-${dev.id}`)).toBeVisible()

      // «Скачать таблицу» — у каждой таблицы по умолчанию (заказчик 20.12): CSV строк под фильтром
      const downloading = page.waitForEvent('download')
      await dicts.positions.getByTestId('table-export').click()
      const download = await downloading
      expect(download.suggestedFilename()).toMatch(/^positions-table-\d{4}-\d{2}-\d{2}\.csv$/)
      const lines = (await downloadText(download)).replace(/^\uFEFF/, '').split('\r\n')
      expect(lines[0]).toContain('Должность;Сотрудников;Ставок')
      const data = lines.slice(1).filter(Boolean)
      expect(data).toHaveLength(hits.length)
      for (const hit of hits) expect(data.some((line) => line.startsWith(`${hit.name};`))).toBe(true)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/positions.png` })

      // карточка должности — по названию; адрес называет должность
      await dicts.openPosition(dev.id)
      await expect(page).toHaveURL(new RegExp(`/admin/positions/${dev.id}$`))
      await expect(page.getByTestId('position-card-title')).toHaveText(dev.name)
      await expect(page.getByTestId('position-card-meta')).toContainText(`Ставок: ${dev.rates}`)
      const card = page.getByTestId('position-card')
      const bandTable = card.getByTestId('position-bands')
      await expect(bandTable).toContainText('Премия %')
      await expect(bandTable).toContainText('Вилка сотрудника')
      for (const grade of new Set(bands.map((b) => b.grade))) await expect(bandTable).toContainText(grade)
      await expect(bandTable.locator('[data-testid^="band-range-"]')).toHaveCount(bands.length)
      // вилку сотрудника получает первая ставка пары должность × грейд — по одной на грейд
      await expect(bandTable.locator('[data-testid^="band-in-use-"]'))
        .toHaveCount(new Set(bands.map((b) => b.grade)).size)
      expect(bands.filter((b) => b.in_use).length).toBe(new Set(bands.map((b) => b.grade)).size)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/position-card.png` })

      // действие шапки — одним рядом: сжимается описание, а не подпись кнопки (кадр 20.12:
      // «Добавить / ставку» двумя строками, высота 48px)
      const add = card.getByTestId('band-add')
      await expect(add).toHaveText('Добавить ставку')
      expect((await add.boundingBox())!.height, 'подпись кнопки шапки в одну строку').toBeLessThanOrEqual(40)

      // окно новой ставки — пустое; отмена ничего не создаёт
      await add.click()
      await expect(dicts.bandDialog).toContainText(`Новая ставка — ${dev.name}`)
      await expect(page.getByTestId('band-grade-input')).toHaveValue('')
      await page.getByTestId('band-cancel').click()
      await expect(dicts.bandDialog).toBeHidden()
      const after = await get<Position[]>(request, '/api/v1/staff/positions', auth)
      expect(after.find((p) => p.id === dev.id)).toEqual(dev)

      // возврат — к списку, откуда пришёл; фильтр на месте
      await page.getByTestId('position-back').click()
      await expect(page).toHaveURL(/\/admin\/positions$/)
      await expect(dicts.positions).toBeVisible()
      await expect(links).toHaveCount(hits.length)
    })

  test('должности АМТ: коды заказчика, карточка с уровнями и расшифровкой, ссылка на загрузку справочника',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const codes = await get<Code[]>(request, '/api/v1/staff/amt/codes', auth)
      const glossary = await get<GlossaryRow[]>(request, '/api/v1/staff/amt/levels', auth)
      const hasGlossary = (code: string) => glossary.some((g) => g.code === code)
      // код с не одним уровнем, у уровней которого есть расшифровка в глоссарии
      const code = codes.find((c) => c.code === '79.1' && c.levels.length > 1 && c.levels.some((l) => hasGlossary(l.level_code)))
        ?? codes.find((c) => c.levels.length > 1 && c.levels.some((l) => hasGlossary(l.level_code)))!
      const level = code.levels.find((l) => hasGlossary(l.level_code))!
      const row = glossary.find((g) => g.code === level.level_code)!
      const hits = codes.filter((c) => c.code.toLowerCase().includes(code.code.toLowerCase())
        || c.activity.toLowerCase().includes(code.code.toLowerCase()))

      await login(page, USERS.admin)
      const dicts = new JobDictionariesPage(page)
      await dicts.openAmt()
      const links = dicts.codeLinks()
      expect(await links.count()).toBeGreaterThan(hits.length)
      await dicts.searchAmt(code.code)
      await expect(links).toHaveCount(hits.length)
      await expect(page.getByTestId(`amt-open-${code.id}`)).toBeVisible()
      // справочник заполняется файлом — ссылка ведёт на страницу направления импорта
      await expect(page.getByTestId('amt-import-link')).toHaveAttribute('href', /#\/imports\/amt$/)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt.png` })

      // карточка кода: адрес называет код, уровни — по этой должности
      await dicts.openCode(code.id)
      await expect(page).toHaveURL(new RegExp(`/admin/amt/${code.id}$`))
      await expect(page.getByTestId('amt-card-title')).toContainText(code.code)
      const levelTable = dicts.amtCard.getByTestId('amt-levels')
      for (const l of code.levels) await expect(levelTable).toContainText(l.level_title)
      await expect(levelTable.locator('[data-testid^="amt-level-edit-"]'))
        .toHaveCount(code.levels.filter((l) => hasGlossary(l.level_code)).length)

      // расшифровка — поля глоссария; отмена ничего не меняет
      await dicts.openLevel(level.id)
      await expect(dicts.levelDialog).toContainText(`Расшифровка уровня ${level.level_code}`)
      await expect(page.getByTestId('amt-level-title-input')).toHaveValue(row.title)
      await expect(page.getByTestId('amt-level-description-input')).toHaveValue(row.description)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/amt-level.png` })
      await page.getByTestId('amt-level-cancel').click()
      await expect(dicts.levelDialog).toBeHidden()
      expect(await get<GlossaryRow[]>(request, '/api/v1/staff/amt/levels', auth)).toEqual(glossary)

      // возврат — к списку, откуда пришёл
      await page.getByTestId('amt-back').click()
      await expect(page).toHaveURL(/\/admin\/amt$/)
      await expect(dicts.amt).toBeVisible()
      await expect(links).toHaveCount(hits.length)
    })
})

import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { activeCycle, adminAuth, employeeId, login, USERS, userAuth } from './helpers'
import { NotificationsPage } from './pages/NotificationsPage'

/**
 * Входящие уведомления (openspec notifications-journal-table): колокольчик ведёт в
 * журнал-таблицу; плашка «Непрочитанные · N» с числом unread_total ответа; включение
 * плашки — запрос unread=true; фильтр вида — запрос event; «Прочитать все» обнуляет
 * счётчик колокольчика. Тест самодостаточен: работает от свежего пользователя —
 * первый запрос его листа заводит приветствие первого входа, ровно одно непрочитанное
 * (не зависит от того, что прочли соседние спеки у сидового админа).
 */

const SHOT_DIR = 'e2e/screenshots/notifications-inbox'

type Mine = { total: number; unread_total: number
  items: { id: number; event: string; title: string; is_read: boolean }[] }

/** свежий пользователь: учётка создаётся первым входом (dev-режим) */
async function freshUser(request: APIRequestContext, name: string) {
  const who = { email: `${name}@example.com`, role: 'employee' }
  const resp = await request.post('/api/v1/auth/dev-token', { data: who })
  expect(resp.status(), await resp.text()).toBe(200)
  return who
}

test('колокольчик → таблица; плашка с числом ответа; плашка и вид — запросами', async ({ page, request }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, await freshUser(request, 'inbox-e2e-1'))
  const inbox = new NotificationsPage(page)

  // колокольчик ведёт на /#/notifications, где таблица по каркасу
  const mineResp = page.waitForResponse((r) => r.url().includes('/notifications/mine'))
  await inbox.openFromBell()
  await expect(inbox.table).toBeVisible()
  const mine = (await (await mineResp).json()) as Mine
  // приветствие первого входа — единственное, и оно непрочитанное
  expect(mine.unread_total).toBe(1)
  await expect(inbox.chipUnread).toHaveText('Непрочитанные · 1')
  await expect(inbox.bellCount).toHaveText('1')
  await expect(inbox.rows()).toHaveCount(1)
  await expect(inbox.table).toContainText('Первый вход')
  // Т12/D9: «Непрочитанные» нажата по умолчанию — первый запрос уже с unread=true
  expect(new URL((await mineResp).url()).searchParams.get('unread'), 'первый запрос — unread=true')
    .toBe('true')
  await expect(inbox.chipUnread).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-table.png` })

  // снятие плашки — запрос без unread: у свежего пользователя прочитанных нет,
  // так что строка всё одна
  const withoutUnread = page.waitForResponse((r) => r.url().includes('/notifications/mine')
    && new URL(r.url()).searchParams.get('unread') === null)
  await inbox.chipUnread.click()
  expect((await withoutUnread).status()).toBe(200)
  await expect(inbox.rows()).toHaveCount(1)

  // фильтр вида — вариант из ответа (название вида с числом), запрос с event
  const withKind = inbox.waitForMineParam('event', 'first-login-self')
  await inbox.pickKind('Первый вход')
  expect((await withKind).status()).toBe(200)
  await expect(inbox.rows()).toHaveCount(1)
})

test('«Прочитать все» обнуляет счётчик колокольчика', async ({ page, request }) => {
  await login(page, await freshUser(request, 'inbox-e2e-2'))
  const inbox = new NotificationsPage(page)
  const mineResp = page.waitForResponse((r) => r.url().includes('/notifications/mine'))
  await inbox.open()
  await expect(inbox.table).toBeVisible()
  expect(((await (await mineResp).json()) as Mine).unread_total).toBe(1)
  await expect(inbox.bellCount).toHaveText('1')

  // действие — запрос read-all; событие refresh-unread → шапка перечитала счётчик
  const read = page.waitForResponse((r) => r.url().includes('/notifications/read-all'))
  await inbox.readAll.click()
  expect((await read).status()).toBe(200)
  await expect(inbox.bellCount).toHaveCount(0)
  await expect(inbox.chipUnread).toHaveText('Непрочитанные · 0')
  // пусто под «Непрочитанными» называет, где прочитанные (К5)
  await expect(inbox.empty).toContainText('Непрочитанных нет')
})

// телефон (openspec: adaptive-layout): юнит-тесты не считают media-правила — геометрия
// журнала на 390×844 проверяется здесь: список уведомлений — время и вид строкой под
// текстом, отдельные колонки «Время», «Вид» и «Прочитано» скрыты (непрочитанное видно
// подсветкой строки), текст целиком на экране без горизонтальной прокрутки, колонка
// действий — значками, прибита справа, как в браузере (заказчик 20.12)
test.describe('журнал на телефоне (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('список: время и вид — под текстом, текст целиком на экране, действия — значками в прибитой колонке', async ({ page, request }) => {
    mkdirSync(SHOT_DIR, { recursive: true })
    await login(page, await freshUser(request, 'inbox-e2e-3'))
    const inbox = new NotificationsPage(page)
    await inbox.open()
    await expect(inbox.rows()).toHaveCount(1)
    // строка есть — но её тело может ещё не отрисоваться: под нагрузкой четырёх стеков замер
    // доставал строку без блока «время · вид» (22.12)
    await expect(inbox.table.locator('.n-meta').first()).toBeVisible()

    const geometry = await inbox.table.evaluate((table) => {
      const head = (name: string) =>
        [...table.querySelectorAll('th')].find((th) => th.textContent?.trim() === name)
      const box = (el: Element | null) => el?.getBoundingClientRect()
      const block = table.querySelector('.p-datatable') as HTMLElement
      // прокручивающийся элемент — сам корень (таблица без scrollHeight-режима) или
      // его контейнер таблицы (scrollable); ищется тот, у кого содержимое шире
      const scroller = [block, ...table.querySelectorAll<HTMLElement>('.p-datatable-table-container')]
        .find((el) => el.scrollWidth > el.clientWidth)
      const actions = head('Действия')
      return {
        heads: [...table.querySelectorAll('th')].map((th) => th.textContent?.trim()),
        meta: table.querySelector('.n-meta')?.textContent?.replace(/\s+/g, ' ').trim(),
        actionsFrozen: actions?.classList.contains('p-datatable-frozen-column') ?? false,
        actionsBox: box(actions ?? null),
        actionsPadding: actions ? parseFloat(getComputedStyle(actions).paddingLeft) : 99,
        textBox: box(table.querySelector('.n-text')),
        scrollsInside: !!scroller,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(geometry.heads, 'колонки телефона').toEqual(['', 'Текст', 'Действия'])
    // время без года и название вида — строкой под текстом
    expect(geometry.meta).toMatch(/^\d{2}\.\d{2} \d{2}:\d{2} · \S/)
    expect(geometry.actionsFrozen, 'колонка действий прибита').toBe(true)
    // прибитая колонка целиком на экране и плотная (сжата до значков)
    expect(geometry.actionsBox!.x, 'колонка действий на экране').toBeGreaterThanOrEqual(0)
    expect(geometry.actionsBox!.right, 'колонка действий не за краем').toBeLessThanOrEqual(390)
    expect(geometry.actionsPadding, 'отступ ячейки уплотнён').toBeLessThanOrEqual(5)
    // текст целиком на экране: не за краем и не под прибитой колонкой — читать без прокрутки
    expect(geometry.textBox!.x, 'текст на экране').toBeGreaterThanOrEqual(0)
    expect(geometry.textBox!.right, 'текст не за колонкой действий')
      .toBeLessThanOrEqual(geometry.actionsBox!.x)
    expect(geometry.scrollsInside, 'таблица не прокручивается по горизонтали').toBe(false)
    expect(geometry.pageOverflow, 'страница не распирается').toBeLessThanOrEqual(0)
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/02-phone.png` })

    // действие строки — на экране без прокрутки блока
    const mark = inbox.table.locator('[data-testid^="notification-mark-"]').first()
    const box = (await mark.boundingBox())!
    expect(box.x, 'действие строки на экране').toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  })
})

test('массовая отметка: галочки у непрочитанных → «Прочитать выбранные» — один запрос с id выбранных', async ({ page, request }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  // событие — две рассылки по циклу сотруднику (вызывает администратор): у сотрудника
  // минимум два непрочитанных; отметим ровно их
  const auth = await adminAuth(request)
  const cycle = { id: await activeCycle(request, auth) }
  const employee = await employeeId(request, USERS.employee.email)
  const mark = `Массовая отметка e2e ${Date.now()}`
  for (const tail of [' — раз', ' — два']) {
    const res = await request.post(`/api/v1/reviews/cycles/${cycle.id}/notify`, {
      headers: auth, data: { employee_ids: [employee], template: 'custom', text: mark + tail } })
    expect(res.status(), 'рассылка по циклу').toBe(200)
  }
  const employeeAuth = await userAuth(request, USERS.employee)
  /** лист сотрудника — эталон: id, текст и число непрочитанных */
  const mine = async () => (await (await request.get('/api/v1/notifications/mine?limit=100',
    { headers: employeeAuth })).json()) as { unread_total: number
      items: { id: number; event: string; body: string }[] }
  const before = await mine()
  const sent = before.items.filter((n) => n.event === 'cycle-broadcast' && n.body.startsWith(mark))
  expect(sent, 'обе рассылки дошли').toHaveLength(2)
  expect(before.unread_total, 'непрочитанных до отметки').toBeGreaterThanOrEqual(2)

  await login(page, USERS.employee)
  const inbox = new NotificationsPage(page)
  await inbox.open()
  // поиск сужает журнал до двух рассылок
  await inbox.filterQ.fill(mark)
  await expect(inbox.rows()).toHaveCount(2)

  // выбрать обе → панель массовых действий → один запрос ровно с двумя id
  for (const n of sent) {
    await inbox.table.locator(`[data-testid="notifications-table-check-${n.id}"] input`).check()
  }
  const bar = page.locator('.mass-bar')
  await expect(bar).toContainText('выбрано: 2')
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/04-mass-bar.png` })
  const sending = page.waitForResponse((r) => r.request().method() === 'POST'
    && r.url().includes('/notifications/read'))
  await page.getByTestId('notifications-read-selected').click()
  const read = await sending
  const body = read.request().postDataJSON() as { ids: number[] }
  expect(body.ids.slice().sort(), 'один запрос с id выбранных').toEqual(sent.map((n) => n.id).sort())
  expect(read.status()).toBe(200)

  // строки прочитаны, выбор снят, счётчик плашки — уменьшен на две;
  // отмеченные ушли из списка («Непрочитанные» по умолчанию, Т12) — прочитанные
  // видны после снятия плашки
  await expect(bar).toHaveCount(0)
  await inbox.showAll()
  for (const n of sent) {
    await expect(inbox.readTag(n.id)).toHaveText('прочитано')
  }
  await expect(inbox.chipUnread).toHaveText(`Непрочитанные · ${before.unread_total - 2}`)
  expect((await mine()).unread_total, 'счётчик сервера').toBe(before.unread_total - 2)
})

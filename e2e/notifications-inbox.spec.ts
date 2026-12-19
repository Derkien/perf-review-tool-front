import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { login } from './helpers'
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
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-table.png` })

  // включение плашки — уходящий запрос с unread=true
  const withUnread = inbox.waitForMineParam('unread', 'true')
  await inbox.chipUnread.click()
  expect((await withUnread).status()).toBe(200)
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
})

// телефон (openspec: adaptive-layout): юнит-тесты не считают media-правила — геометрия
// журнала на 390×844 проверяется здесь: текст не сжат до нескольких слов, «Прочитано»
// скрыт (непрочитанное видно подсветкой строки), колонка действий не прибита (110 px
// съедали треть экрана) и достигается прокруткой внутри блока
test.describe('журнал на телефоне (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('текст держит ширину, «Прочитано» скрыт, действия — прокруткой внутри блока', async ({ page, request }) => {
    mkdirSync(SHOT_DIR, { recursive: true })
    await login(page, await freshUser(request, 'inbox-e2e-3'))
    const inbox = new NotificationsPage(page)
    await inbox.open()
    await expect(inbox.rows()).toHaveCount(1)

    const geometry = await inbox.table.evaluate((table) => {
      const head = (name: string) =>
        [...table.querySelectorAll('th')].find((th) => th.textContent?.trim() === name)
      const box = (el: Element | null) => el?.getBoundingClientRect()
      const block = table.querySelector('.p-datatable') as HTMLElement
      // прокручивающийся элемент — сам корень (таблица без scrollHeight-режима) или
      // его контейнер таблицы (scrollable); ищется тот, у кого содержимое шире
      const scroller = [block, ...table.querySelectorAll<HTMLElement>('.p-datatable-table-container')]
        .find((el) => el.scrollWidth > el.clientWidth)
      return {
        readHidden: head('Прочитано') ? getComputedStyle(head('Прочитано')!).display === 'none' : null,
        actionsFrozen: head('Действия')?.classList.contains('p-datatable-frozen-column'),
        textWidth: box(table.querySelector('.n-text'))?.width ?? 0,
        scrollsInside: !!scroller,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(geometry.readHidden, '«Прочитано» на телефоне скрыт').toBe(true)
    expect(geometry.actionsFrozen, 'колонка действий не прибита').toBe(false)
    expect(geometry.textWidth, 'текст не уже 240 px').toBeGreaterThanOrEqual(240)
    expect(geometry.scrollsInside, 'таблица прокручивается внутри блока').toBe(true)
    expect(geometry.pageOverflow, 'страница не распирается').toBeLessThanOrEqual(0)
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/02-phone.png` })

    // действие строки достижимо: прокрутка блока доводит колонку действий до экрана
    const actions = inbox.table.locator('th', { hasText: 'Действия' })
    await actions.scrollIntoViewIfNeeded()
    const box = (await actions.boundingBox())!
    expect(box.x, 'колонка действий после прокрутки — на экране').toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/03-phone-actions.png` })
  })
})

import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { adminAuth, employeeId, login, notifications, USERS, userAuth } from './helpers'
import { NotificationsAdminPage } from './pages/NotificationsAdminPage'
import { OutboxPage } from './pages/OutboxPage'

/**
 * Виды уведомлений и реестр (change notifications-admin-registry). Каталог описан
 * по единому реестру видов; вид выключается и включается переключателем с
 * подтверждением (правка общей настройки точным списком); выключенный вид не доходит
 * ни одному получателю, а попытка остаётся в «Логе рассылки» строкой «не отправлено:
 * вид выключен». Реестр показывает уведомления всех пользователей с фильтрами по
 * виду, получателю, периоду и прочтению. Эталон списков — тот же API.
 * Событие для проверки — рассылка по циклу: её вызывает администратор.
 */
const SHOT_DIR = 'e2e/screenshots/notifications-admin'
const KIND = 'cycle-broadcast'

type Auth = { Authorization: string }
type Kind = { code: string; title: string; trigger: string; audience: string
  machine: string | null; machine_title: string | null; enabled: boolean }
type RegistryPage = { total: number
  items: { id: number; recipient: string; event: string; title: string; url: string | null }[] }

/** кадр экрана (не «вся страница»: плавающие шапки таблиц и колонка меню в ней — артефакты);
 *  target — что должно быть в кадре (по умолчанию верх страницы) */
async function shot(page: Page, name: string, target?: Locator) {
  if (target) await target.scrollIntoViewIfNeeded()
  else await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png` })
}
/** «строк: N» — точное число: иначе «строк: 3» находило бы и «строк: 30» */
const countIs = (table: Locator, n: number) =>
  expect(table.getByText(new RegExp(`^строк: ${n}$`))).toBeVisible()
/** реестр уведомлений — эталон таблицы в интерфейсе (тот же API с теми же фильтрами) */
async function registry(r: APIRequestContext, auth: Auth,
                        params: Record<string, string | number>): Promise<RegistryPage> {
  const res = await r.get('/api/v1/admin/notifications', { headers: auth, params })
  expect(res.status(), 'реестр уведомлений').toBe(200)
  return (await res.json()) as RegistryPage
}
/** рассылка по циклу одному сотруднику — событие вида «Рассылка по циклу» */
async function broadcast(r: APIRequestContext, auth: Auth, cycleId: number, employee: number,
                         text: string) {
  const res = await r.post(`/api/v1/reviews/cycles/${cycleId}/notify`, {
    headers: auth, data: { employee_ids: [employee], template: 'custom', text },
  })
  expect(res.status(), 'рассылка по циклу').toBe(200)
  return (await res.json()) as { sent: number }
}
/** дошло ли письмо сотруднику (in-app уведомление вида с этим текстом) */
async function received(r: APIRequestContext, text: string) {
  return (await notifications(r, USERS.employee)).items
    .filter((n) => n.event === KIND && n.body === text)
}
const isoDate = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test.describe('Виды уведомлений и реестр (change notifications-admin-registry)', () => {
  test.beforeAll(() => { mkdirSync(SHOT_DIR, { recursive: true }) })

  // вид возвращён в строй, даже если сценарий упал на середине
  test.afterAll(async ({ request }) => {
    await request.put('/api/v1/admin/settings', { headers: await adminAuth(request),
      data: { values: { notifications_disabled: [] } } })
  })

  test('вид выключается и включается; выключенный не доходит, попытка — строкой «не отправлено» в журнале', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const catalog = await (await request.get('/api/v1/admin/notifications/kinds',
      { headers: auth })).json() as { channels: string[]; kinds: Kind[] }
    const kind = catalog.kinds.find((k) => k.code === KIND)!
    const cycle = ((await (await request.get('/api/v1/reviews/cycles',
      { headers: auth })).json() as { id: number }[])[0])!
    const employee = await employeeId(request, USERS.employee.email)
    const me = await (await request.get('/api/v1/auth/me',
      { headers: await userAuth(request, USERS.employee) })).json() as { id: number }
    /** строки реестра этого вида этому сотруднику — эталон таблицы */
    const mine = () => registry(request, auth, { event: KIND, user_id: me.id })

    await login(page, USERS.admin)
    const view = new NotificationsAdminPage(page)
    // каталог — свой раздел (один раздел — одна таблица): реестра на нём нет
    await view.openKinds()
    await expect(view.registry).toHaveCount(0)
    // каталог описан целиком: колонки по описанию вида, все виды реестра — в таблице
    await expect(view.kinds.locator('thead th'))
      .toHaveText(['Вид', 'Когда возникает', 'Кому', 'Ссылка ведёт', 'Стейт-машина', 'Состояние'])
    await expect(view.kinds.locator('tbody tr')).toHaveCount(catalog.kinds.length)
    const row = view.kindRow(KIND)
    await expect(row).toContainText(KIND)
    await expect(row).toContainText(kind.title)
    await expect(row).toContainText(kind.trigger)
    await expect(row).toContainText(kind.audience)
    // вид со стейт-машиной — ссылкой на её страницу в админке
    await expect(view.kinds.getByTestId(`kind-machine-${KIND}`))
      .toHaveAttribute('href', `#/admin/state-machines/${kind.machine}`)
    await expect(view.kinds.getByTestId(`kind-machine-${KIND}`)).toHaveText(kind.machine_title!)
    await expect(view.kindSwitch(KIND)).toHaveAttribute('aria-checked', 'true')
    await shot(page, '01-kinds')
    await shot(page, '01a-kinds-scrolled', view.kindRow(KIND))

    // эталон: вид включён — рассылка доходит (ровно одна запись)
    expect((await broadcast(request, auth, cycle.id, employee, 'Тест: до выключения')).sent).toBe(1)
    expect(await received(request, 'Тест: до выключения')).toHaveLength(1)

    // выключить: модалка называет вид и кому перестанет приходить; подтверждение —
    // правка настройки точным списком выключенных
    await view.kindSwitch(KIND).click()
    const confirmOff = view.confirm('Выключить уведомление?')
    await expect(confirmOff).toContainText(`Вид: ${kind.title}`)
    await expect(confirmOff).toContainText(`Перестанет приходить: ${kind.audience}`)
    await expect(confirmOff).toContainText('не отправлено')
    await shot(page, '02-confirm-off', row)
    const put = page.waitForRequest((r) =>
      r.url().includes('/api/v1/admin/settings') && r.method() === 'PUT')
    await confirmOff.getByRole('button', { name: 'Выключить', exact: true }).click()
    const body = (await put).postDataJSON() as { values: { notifications_disabled: string[] } }
    expect(body.values.notifications_disabled).toContain(KIND)
    await expect(view.kindSwitch(KIND)).toHaveAttribute('aria-checked', 'false')
    await expect(row).toContainText('выключил')
    await shot(page, '03-kind-off', row)

    // событие вида: получателю ничего не приходит; попытка — строкой «не отправлено»
    expect((await broadcast(request, auth, cycle.id, employee, 'Тест: вид выключен')).sent).toBe(0)
    expect(await received(request, 'Тест: вид выключен')).toHaveLength(0)

    // «Лог рассылки»: фильтр по виду находит неудавшуюся попытку
    const outbox = new OutboxPage(page)
    await outbox.open()
    const byKind = page.waitForRequest((r) =>
      r.url().includes('/api/v1/admin/notifications/outbox') && r.url().includes(`event=${KIND}`))
    await outbox.selectKind(kind.title)
    await byKind
    const held = outbox.table.locator('tbody tr').filter({ hasText: 'вид выключен' })
    await expect(held.first()).toBeVisible()
    await expect(held.first()).toContainText('skipped')
    await expect(held.first()).toContainText(KIND)
    await shot(page, '04-outbox-held')

    // реестр — свой раздел: фильтры по виду и получателю — строки этого вида этому
    // сотруднику, новой (не доставленной) строки нет; каталога на нём нет
    await view.open()
    await expect(view.kinds).toHaveCount(0)
    const byKindAndUser = page.waitForRequest((r) =>
      r.url().includes('/api/v1/admin/notifications?') && r.url().includes(`user_id=${me.id}`))
    await view.filterKind(kind.title)
    const recipient = (await mine()).items[0]!.recipient
    await view.filterRecipient(recipient)
    await byKindAndUser
    const shown = await mine()
    await countIs(view.registry, shown.total)
    for (const line of await view.registry.locator('tbody tr').all()) {
      await expect(line).toContainText(kind.title)
      await expect(line).toContainText(recipient)
    }
    await expect(view.registry).not.toContainText('Тест: вид выключен')
    await shot(page, '05-registry', view.registry)

    // включить обратно (в разделе каталога) — доставляется
    await view.openKinds()
    await view.kindSwitch(KIND).click()
    const confirmOn = view.confirm('Включить уведомление?')
    await expect(confirmOn).toContainText(`Снова будет приходить: ${kind.audience}`)
    await shot(page, '06-confirm-on', row)
    await confirmOn.getByRole('button', { name: 'Включить', exact: true }).click()
    await expect(view.kindSwitch(KIND)).toHaveAttribute('aria-checked', 'true')
    expect((await broadcast(request, auth, cycle.id, employee, 'Тест: вид включён')).sent).toBe(1)
    expect(await received(request, 'Тест: вид включён')).toHaveLength(1)
    await view.open()
    await view.registry.locator('.app-table-filters button[aria-label="Обновить"]').click()
    await expect(view.registry).toContainText('Тест: вид включён')
    await countIs(view.registry, shown.total + 1)
  })

  test('реестр: плашка «Непрочитанные · N», период и ссылка уведомления', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const FIRST_LOGIN = 'first-login-self'
    /** строки «первого входа» — эталон таблицы (вход администратора даёт минимум одну) */
    const oracle = (params: Record<string, string | number> = {}) =>
      registry(request, auth, { event: FIRST_LOGIN, ...params })

    await login(page, USERS.admin)
    const view = new NotificationsAdminPage(page)
    await view.open()
    const all = await oracle()
    expect(all.total).toBeGreaterThan(0)
    await view.filterKind('Первый вход')
    await countIs(view.registry, all.total)
    // куда ведёт уведомление — действием-значком в закреплённой колонке (в колонке
    // действий нет текста, заказчик 20.12); адрес — в подсказке
    const first = all.items[0]!
    const open = view.registry.getByTestId(`notification-open-${first.id}`)
    await expect(open).toHaveText('')
    await expect(open).toHaveAttribute('aria-label', 'Открыть')

    // плашка — с числом сервера; нажатие сужает до непрочитанных, повторное — снимает
    const unread = await oracle({ unread: 'true' })
    const chip = view.registry.getByTestId('filter-notification-unread')
    await expect(chip).toHaveText(`Непрочитанные · ${unread.total}`)
    await chip.click()
    await countIs(view.registry, unread.total)
    await shot(page, '07-registry-unread', view.registry)
    await chip.click()
    await countIs(view.registry, all.total)

    // период: прошлый месяц — пусто (мир стека создан сегодня); сегодня — строки на месте
    await view.openPeriod()
    await view.prevMonth()
    const lastMonth = await page.evaluate(() => {
      const d = new Date()
      d.setDate(1)
      d.setMonth(d.getMonth() - 1)
      return d
    })
    const inLastMonth = page.waitForRequest((r) => r.url().includes(`date_from=${isoDate(lastMonth).slice(0, 7)}-01`)
      && r.url().includes(`date_to=${isoDate(lastMonth).slice(0, 7)}-02`))
    await view.day(1).click()
    await view.day(2).click()
    await inLastMonth
    await expect(view.calendar).toBeHidden()
    await countIs(view.registry, 0)
    await expect(view.registry.getByTestId('notifications-empty')).toBeVisible()
    // «сегодня» — по UTC: сервер хранит время в UTC (правило app-clock), локальная дата
    // в 00:00–03:00 МСК уже завтра — фильтр по ней срезал бы свежие строки (прогон в 02:56)
    const todayIso = await page.evaluate(() => new Date().toISOString().slice(0, 10))
    await view.openPeriod()
    await view.nextMonth()
    // месяц UTC не позже локального: на границе месяца календарь — на месяц назад
    if (todayIso.slice(0, 7) !== isoDate(new Date()).slice(0, 7)) {
      await view.prevMonth()
    }
    const todayOnly = page.waitForRequest((r) => r.url().includes(`date_from=${todayIso}`)
      && r.url().includes(`date_to=${todayIso}`))
    await view.day(Number(todayIso.slice(8, 10))).click()
    await view.day(Number(todayIso.slice(8, 10))).click()
    await todayOnly
    await countIs(view.registry, (await oracle({ date_from: todayIso, date_to: todayIso })).total)
    await shot(page, '08-registry-today', view.registry)

    // значок ведёт по адресу уведомления (строки «первого входа» созданы сегодня —
    // фильтр периода их не срезал) — переход без перезагрузки страницы
    await open.click()
    await expect(page).toHaveURL(new RegExp(`${first.url}$`))
  })
})

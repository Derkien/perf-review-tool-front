import { expect, test } from '@playwright/test'
import { adminAuth, createDraft, importStaffBook, login, USERS } from './helpers'
import { IncomingPage } from './pages/IncomingPage'
import { LayoutPage } from './pages/LayoutPage'

/**
 * Единая навигация (openspec: ui-rules-guard; заказчик 20.12: «должны быть единые
 * правила того, как мы переходим и навигаем»): тропа — хлебные крошки («Perf Review ›
 * раздел › страница», последняя — не ссылка), клик по родительской крошке — прежний
 * возврат к списку (из списка — назад по истории, по прямой ссылке — переход к списку);
 * «Назад» в колонке админки выходит из неё одним кликом — в последний маршрут вне
 * админки визита (после перезагрузки — дашборд), по истории разделы не перебирает;
 * пункт «Админ» возвращает в последний открытый раздел визита. Черновик из реестра
 * «Пакетов импорта» ведёт в мастер, где его продолжают (а не в пустую карточку).
 *
 * Списки приходят после адреса — строку ждём, а не считаем: подсчёт сразу после goto
 * читал пустую таблицу, и четыре сцены молча уходили в skip (проверки не было вовсе).
 */
const PACKAGES = '/#/admin/incoming'
const OPEN_PACKAGE = '[data-testid^="incoming-open-"]'

type RegistryPage = { items: { id: number; url: string | null }[] }

test.describe('возврат по цепочке входа', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.waitForLoadState('networkidle').catch(() => {})
  })

  test('из списка в карточку и обратно: возврат — родительская крошка (назад по истории), браузерный «назад» из списка не возвращает в карточку', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    await link.click()
    const cardUrl = page.url()
    expect(cardUrl).toMatch(/\/admin\/incoming\/\d+$/)
    await layout.goBackToParent()
    await expect(page).toHaveURL(/\/admin\/incoming$/)
    // записи «список → карточка → список» не стало: браузерный «назад» из списка ведёт
    // туда, где были до списка, — не в карточку
    await page.goBack()
    await expect(page).not.toHaveURL(/\/admin\/incoming/)
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('по прямой ссылке (истории под карточкой нет): родительская крошка открывает список', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    // название пакета — кнопка перехода (строка не кнопка): адрес карточки — из её testid
    const id = (await link.getAttribute('data-testid'))!.slice('incoming-open-'.length)
    // прямая ссылка: приложение открыто заново сразу на карточке (как из письма или
    // чужой ссылки) — под ней в истории нет списка
    await page.goto('about:blank')
    await page.goto(`${PACKAGES}/${id}`)
    await page.getByTestId('incoming-card').waitFor()
    await layout.goBackToParent()
    await expect(page).toHaveURL(/\/admin\/incoming$/)
  })

  test('из журнала уведомлений — в карточку пакета: браузерный «назад» возвращает к журналу, крошки называют «Perf Review › Пакеты импорта › Пакет #N»',
    async ({ page, request }) => {
      const layout = new LayoutPage(page)
      // сцена заказчика: «из-за уведомления попал во входящие изменения… не смог попасть
      // назад к уведомлениям, откуда перешёл». Уведомление со ссылкой на карточку пакета —
      // своё: тестовая ветка приходит и уходит книгами (за собой — мир сида), уход ветки —
      // кадровое событие пакета
      const auth = await adminAuth(request)
      await importStaffBook(request, auth, 'staff-hr-world.xlsx')
      const gone = await importStaffBook(request, auth, 'staff-org-seed.xlsx', true)
      expect(gone.hr_events?.events.length).toBeGreaterThan(0)
      const cardPath = `/admin/incoming/${gone.batch_id}`
      const registry = await request.get('/api/v1/admin/notifications',
        { headers: auth, params: { event: 'hr_events_processed' } })
      expect(registry.status(), 'реестр уведомлений').toBe(200)
      const target = ((await registry.json()) as RegistryPage).items.find((n) => n.url === cardPath)!
      expect(target, 'уведомление о пакете в реестре').toBeTruthy()

      await page.goto('/#/admin/notifications')
      const open = page.getByTestId(`notification-open-${target.id}`)
      await open.waitFor()
      const here = page.url()
      await open.click()
      await expect(page).toHaveURL(new RegExp(`${cardPath}$`))
      // тропа карточки — иерархия раздела, не история (NN/g): раздел — ссылка,
      // название пакета — последняя крошка без ссылки
      await expect(layout.crumb(0)).toHaveText('Perf Review')
      await expect(layout.crumb(1)).toHaveText('Пакеты импорта')
      await expect(layout.crumb(2)).toHaveText(`Пакет #${gone.batch_id}`)
      expect(await layout.crumb(2).getAttribute('href'), 'последняя крошка — не ссылка').toBeNull()
      // назад браузером — к журналу, откуда пришли
      await page.goBack()
      await expect(page).toHaveURL(here)
      await expect(page.getByTestId('notifications')).toBeVisible()
    })

  test('«Назад» из админки — один клик из раздела и из карточки: последний маршрут вне админки; «Админ» — в последний раздел визита', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto('/#/staff')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.getByRole('link', { name: 'Админ' }).click()
    // первый доступный раздел в адресе (полный админ — «Пользователи и роли»)
    await expect(page).toHaveURL(/\/admin\/users$/)
    // прогулка по трём разделам подряд — история не должна влиять на «Назад»
    for (const section of ['positions', 'incoming']) {
      await page.goto(`/#/admin/${section}`)
      await page.waitForLoadState('networkidle').catch(() => {})
    }
    // подпись называет место: последний маршрут вне админки визита — /staff
    await expect(layout.adminBack).toContainText('К сотрудникам')
    await layout.adminBack.click()
    await expect(page).toHaveURL(/\/staff$/)

    // «Админ» общего меню — в последний открытый раздел визита
    await page.getByRole('link', { name: 'Админ' }).click()
    await expect(page).toHaveURL(/\/admin\/incoming$/)

    // и из карточки сущности — тот же выход одним кликом
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    await link.click()
    await expect(page).toHaveURL(/\/admin\/incoming\/\d+$/)
    await layout.adminBack.click()
    await expect(page).toHaveURL(/\/staff$/)
  })

  test('после перезагрузки раздела «Назад» ведёт на дашборд и подписан «На дашборд»', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto('/#/admin/users')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.reload()
    await page.getByTestId('admin-back').waitFor()
    await expect(layout.adminBack).toContainText('На дашборд')
    await layout.adminBack.click()
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('вкладка карточки — заменой записи истории: браузерный «назад» уходит из карточки, а не перебирает вкладки', async ({ page }) => {
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    await link.click()
    const card = page.getByTestId('incoming-card')
    for (const title of ['Журнал переходов', 'Аудит']) {
      await card.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) }).click()
      await expect(page).toHaveURL(/tab=/)
    }
    await page.reload()
    await expect(page).toHaveURL(/tab=audit/) // вкладка переживает рефреш
    await page.goBack()
    await expect(page).not.toHaveURL(/\/admin\/incoming\/\d+/)
  })

  test('хаб → направление → черновик → закрыть: возврат по цепочке крошками, к перечню — не снова на страницу пакета',
    async ({ page, request }) => {
      // петля (20.12, вечер): страница мастера считалась страницей перечня — «К импорту
      // данных» возвращала в закрытый мастер
      const auth = await adminAuth(request)
      const draftId = await createDraft(request, auth, 'staff', 'staff-org-seed.xlsx')
      await page.goto('/#/imports')
      const direction = page.getByTestId('import-direction-staff')
      await direction.waitFor()
      await direction.click()
      await expect(page).toHaveURL(/\/imports\/staff$/)
      await page.getByTestId(`import-open-${draftId}`).click()
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${draftId}$`))
      await expect(page.getByTestId(`import-panel-${draftId}`)).toBeVisible()
      // закрыть — крошкой-родителем «Кадровая матрица» (кнопки закрытия и стрелок нет)
      const layout = new LayoutPage(page)
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/imports\/staff$/)
      await expect(page.getByTestId(`import-panel-${draftId}`)).toHaveCount(0)
      // к перечню — крошкой-родителем «Импорт данных»
      await expect(layout.crumb(1)).toHaveText('Импорт данных')
      await layout.crumb(1).click()
      await expect(page).toHaveURL(/\/imports$/)
      await expect(page.getByTestId('imports-lead')).toBeVisible()
      // записи закрытой страницы под перечнем нет: браузерный «назад» уходит из перечня
      await page.goBack()
      await expect(page).not.toHaveURL(new RegExp(`/imports/staff/${draftId}`))
    })

  test('черновик из реестра «Пакеты импорта» — в мастер, а не в пустую карточку; карточка черновика говорит, что применения не было',
    async ({ page, request }) => {
      // заказчик 20.12: «черновик лежит в пакетах импорта, то есть в другом отделе» — из
      // реестра черновик открывался карточкой с пустыми вкладками и без выхода к работе
      const auth = await adminAuth(request)
      const draftId = await createDraft(request, auth, 'staff', 'staff-org-seed.xlsx')
      const incoming = new IncomingPage(page)
      await incoming.open()
      await expect(incoming.batchLink(draftId)).toHaveCount(0)
      await incoming.continueDraft(draftId)
      // закрыли страницу пакета крошкой-родителем — на странице направления;
      // к перечню — крошкой-родителем «Импорт данных» (стрелок «← к списку» нет)
      const layout = new LayoutPage(page)
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/imports\/staff$/)
      await expect(layout.crumb(1)).toHaveText('Импорт данных')
      await layout.crumb(1).click()
      await expect(page).toHaveURL(/\/imports$/)

      // по прямой ссылке — карточка черновика: сказано, что применения не было, и ведёт в мастер
      await page.goto(`/#/admin/incoming/${draftId}`)
      await expect(incoming.draftNote).toContainText('Пакет ещё черновик — применение не запускалось')
      await page.screenshot({ path: 'e2e/screenshots/navigation-chain/draft-card.png' })
      await incoming.continueFromCard.click()
      await expect(page.getByTestId(`import-panel-${draftId}`)).toBeVisible()
    })
})

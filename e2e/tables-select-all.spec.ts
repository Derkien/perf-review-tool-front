import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test'
import { adminAuth, employeeId, login, userAuth, USERS, type Auth } from './helpers'
import { SelfReviewsPage } from './pages/SelfReviewsPage'

/**
 * Колонка выбора и масса (change tables-select-all, Т7). Заказчик 23.12: «Стоит галочка
 * в шапке таблицы рядом с сотрудником. Она отмечена как чекнутая, но никакие галочки
 * дальше не чекаются. Как будто бы масс-экшен не работает»; «если в таблице масс-экшены
 * не предусмотрены, не выводи эту колонку. Зачем эта пустая галочка, которая вызывает
 * недоумевание только?». Причина — AppTable: строк с галочкой нет, а «выбраны все» по
 * пустому набору давал true. Правило: строк, к которым применима масса, нет — колонки
 * выбора нет вовсе; есть — шапка отмечает именно их. Страница — «Анкеты цикла»:
 * кому дать галочку, считает сервер (can_send).
 *
 * В демо-мире выбираемых анкет нет ни в одном цикле: в поздних циклах анкеты разосланы
 * самим переходом «Начать оценки пиров», в ранних рассылка не открыта. Поэтому «рассылка
 * открыта» собирается на своём цикле публичным API — так «досылка» и возникает в жизни:
 * анкета на переходе осталась без пиров (blocked), пиры добавлены позже. Состав — три
 * человека: двое останутся без пиров, третий — пиры, которых можно вернуть (рукль не
 * добавляет пира назад в снятое: нужен участник вне их базовых наборов). Снять пиров
 * ниже минимума нельзя (422) — минимум на время снятия поднят. Тест не оставляет
 * следов: цикл отменяется, peers_min возвращается (finally).
 */

/** Дзюба — вторая анкета без пиров; Самородский — не рукль ни тому, ни другому */
const SECOND = { email: 'dziuba_v_s@itgri.ru', role: 'employee' }
const DONOR = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' }
const SCENE = [USERS.employee, SECOND, DONOR]

type RegistryRow = { id: number; employee_id: number; employee_name: string;
  status: string; can_send: boolean }

async function ok<T>(resp: APIResponse, what: string): Promise<T> {
  expect(resp.status(), `${what}: ${await resp.text()}`).toBeLessThan(300)
  return await resp.json() as T
}

async function registryRows(r: APIRequestContext, auth: Auth, cycleId: number): Promise<RegistryRow[]> {
  const body = await ok<{ items: RegistryRow[] }>(await r.get('/api/v1/reviews/self-reviews',
    { headers: auth, params: { cycle_id: cycleId, page_size: 200 } }), 'реестр анкет')
  return body.items
}

async function setPeersMin(r: APIRequestContext, auth: Auth, value: number) {
  await ok(await r.put('/api/v1/admin/settings', { headers: auth, data: { values: { peers_min: value } } }),
    `peers_min → ${value}`)
}

/** Сцена «рассылка открыта, есть что дослать»: свой цикл на стадии оценок пиров, две
 *  анкеты приняты и не отправлены (can_send), третья ушла переходом. */
async function openSendWindow(r: APIRequestContext, admin: Auth) {
  const [first, second, donor] = await Promise.all(SCENE.map((w) => employeeId(r, w.email)))
  const staff = await ok<{ id: number }[]>(await r.get('/api/v1/staff/employees',
    { headers: admin, params: { active: true, page_size: 200 } }), 'сотрудники')
  const cycle = await ok<{ id: number }>(await r.post('/api/v1/reviews/cycles', { headers: admin,
    data: { name: `e2e шапка «отметить всех» ${Date.now()}` } }), 'свой цикл')
  const cycleId = cycle.id
  await ok(await r.post(`/api/v1/reviews/cycles/${cycleId}/participants/exclude`, { headers: admin,
    data: { employee_ids: staff.map((e) => e.id).filter((id) => ![first, second, donor].includes(id)),
      reason: 'Сотрудник не участвует в этом ревью' } }), 'состав цикла')
  const report = await ok<{ rows: { employee_id: number; suggested: string }[] }>(
    await r.get(`/api/v1/admin/cycles/${cycleId}/competency-preflight`, { headers: admin }), 'preflight')
  await ok(await r.post(`/api/v1/reviews/cycles/${cycleId}/transition/start_self_review`, { headers: admin,
    data: { preflight_decisions: report.rows.map((row) => ({ employee_id: row.employee_id, decision: row.suggested })) } }),
  'старт сбора анкет')

  // все трое отправили анкеты (минимум пиров соблюдён — база сида), админ принял
  for (const who of SCENE) {
    await ok(await r.post('/api/v1/reviews/self', { headers: await userAuth(r, who), data: {
      cycle_id: cycleId, submit: true,
      achievements: [{ text: 'E2E: достижение для шапки «отметить всех»', self_rating: 'A' },
        { text: 'E2E: второе достижение', self_rating: 'B' }] } }), `анкета ${who.email}`)
  }
  const accepted = await registryRows(r, admin, cycleId)
  for (const row of accepted) {
    await ok(await r.post(`/api/v1/reviews/self-reviews/${row.id}/accept`, { headers: admin, data: {} }),
      `приём анкеты ${row.employee_name}`)
  }
  const withoutPeers = accepted.filter((row) => [first, second].includes(row.employee_id))
    .map((row) => row.id).sort((a, b) => a - b)
  expect(withoutPeers, 'анкеты двоих в реестре').toHaveLength(2)

  // двоим рукль снимает всех пиров: набор «неполный» (минимум выше числа пиров) —
  // снимать можно любого; после — минимум прежний
  const settings = await ok<{ peers_min: number; peers_max: number }>(
    await r.get('/api/v1/admin/settings', { headers: admin }), 'настройки')
  await setPeersMin(r, admin, settings.peers_max)
  for (const id of [first, second]) {
    const peers = await ok<{ merged: { final: { id: number }[] } }>(await r.get('/api/v1/reviews/peer-selections',
      { headers: admin, params: { employee_id: id, cycle_id: cycleId } }), 'пиры анкеты')
    await ok(await r.put(`/api/v1/reviews/peer-selections/${id}`, { headers: admin,
      data: { cycle_id: cycleId, remove_ids: peers.merged.final.map((p) => p.id) } }), 'снять пиров')
  }
  await setPeersMin(r, admin, settings.peers_min)

  // переход: безусловный гейт «все анкеты приняты» пройден; рассылает он сам —
  // двоих без пиров блокирует (unsent), третий уходит
  const moved = await ok<{ blocked: { id: number }[] }>(await r.post(
    `/api/v1/reviews/cycles/${cycleId}/transition/start_peer_review`, { headers: admin }), 'переход к оценкам пиров')
  expect(moved.blocked.map((b) => b.id).sort((a, b) => a - b), 'переход блокирует анкеты без пиров')
    .toEqual(withoutPeers)

  // пиры возвращены — анкеты можно дослать вручную
  for (const id of [first, second]) {
    await ok(await r.put(`/api/v1/reviews/peer-selections/${id}`, { headers: admin,
      data: { cycle_id: cycleId, add_ids: [donor] } }), 'пиры возвращены')
  }
  const rows = await registryRows(r, admin, cycleId)
  const unsent = rows.filter((row) => row.can_send)
  expect(unsent.map((row) => row.id).sort((a, b) => a - b), 'дослать можно ровно две анкеты без пиров')
    .toEqual(withoutPeers)
  return { cycleId, unsent, sentName: rows.find((row) => !row.can_send)!.employee_name }
}

test.describe('«Анкеты цикла»: шапка «отметить всех» и масса (change tables-select-all, Т7)', () => {
  test('рассылка открыта: шапка отмечает только неотправленные, «Отправить на оценку» — один запрос со всеми id; после — колонки выбора нет', async ({ page, request }) => {
    test.setTimeout(120_000)
    const admin = await adminAuth(request)
    const before = await ok<{ peers_min: number }>(await request.get('/api/v1/admin/settings', { headers: admin }), 'настройки')
    let cycleId = 0
    try {
      const scene = await openSendWindow(request, admin)
      cycleId = scene.cycleId
      await login(page, USERS.admin)
      const registry = new SelfReviewsPage(page)
      await registry.open(cycleId)
      // две неотправленные — открытые строки (Т12); третья, отправленная переходом, —
      // закрытая: «Все», чтобы проверить, что у неё галочки нет, а не что её нет
      await registry.showAllStatuses()

      // шапка включена и не отмечена; галочки — только у двух неотправленных (Т7)
      await expect(registry.checkAll).toBeEnabled()
      await expect(registry.checkAll).not.toBeChecked()
      await expect(registry.rowChecks).toHaveCount(2)
      await expect(registry.rowCheck(scene.sentName)).toHaveCount(0)
      await expect(registry.massBar).toHaveCount(0)

      await registry.checkAll.click()
      await expect(registry.checkAll).toBeChecked()
      for (const row of scene.unsent) await expect(registry.rowCheck(row.employee_name).locator('input')).toBeChecked()
      await expect(registry.massBar).toContainText('выбрано: 2')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/tables-select-all/01-check-all-selected.png' })

      await registry.sendSelected(scene.unsent.map((row) => row.id))

      // отправлены — выбирать больше нечего: колонки выбора нет, панель массы ушла
      await expect(registry.checkAll).toHaveCount(0)
      await expect(registry.rowChecks).toHaveCount(0)
      await expect(registry.massBar).toHaveCount(0)
      await expect(registry.firstHeader, 'первая колонка — данные').toContainText('Сотрудник')
    } finally {
      if (cycleId) {
        await ok(await request.post(`/api/v1/reviews/cycles/${cycleId}/cancel`, { headers: admin,
          data: { reason: 'Цикл создан по ошибке' } }), 'отмена своего цикла')
      }
      await setPeersMin(request, admin, before.peers_min)
    }
  })

  test('рассылка закрыта: строки есть, выбирать нечего — колонки выбора нет, у строк галочек нет', async ({ page, request }) => {
    const admin = await adminAuth(request)
    // как открывал заказчик — без цикла в адресе (цикл по умолчанию — где анкеты уже есть);
    // затем сидовый цикл поздней стадии по имени: анкеты разосланы переходом, досылать нечего
    const cycles = await ok<{ id: number; name: string }[]>(await request.get('/api/v1/reviews/cycles', { headers: admin }), 'циклы')
    const later = cycles.find((c) => c.name === 'Тестовый цикл · peer-review')!
    expect(later, 'цикл «Тестовый цикл · peer-review» в мире сида').toBeTruthy()

    await login(page, USERS.admin)
    const registry = new SelfReviewsPage(page)
    for (const cycleId of [undefined, later.id]) {
      await registry.open(cycleId)
      // разосланные анкеты — закрытые строки (Т12): «Все»
      await registry.showAllStatuses()
      await expect(registry.table.getByRole('row').nth(1), 'строки анкет на экране').toBeVisible()
      // пустой галочки, вызывающей недоумение, нет: ни шапки, ни галочек строк
      await expect(registry.checkAll).toHaveCount(0)
      await expect(registry.rowChecks).toHaveCount(0)
      await expect(registry.firstHeader, 'первая колонка — данные').toContainText('Сотрудник')
      await expect(registry.massBar).toHaveCount(0)
      if (cycleId) await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/tables-select-all/02-no-selection-column.png' })
    }
  })
})

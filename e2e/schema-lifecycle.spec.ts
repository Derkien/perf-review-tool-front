import { expect, test } from '@playwright/test'
import { adminAuth, apiAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Реестр оценщиков и жизненный цикл версии (change 4) — через UI админки.
 * Мир сида: черновик soft v2 на руках, активные версии без реестра (переходный
 * режим — маршрутизация по орг-структуре). Регрессия: после «Готова к активации»
 * кнопка «Активировать» пропадала — ready-версия застревала.
 */
test('change 4: черновик → ответственные → готова → активация → архив; маршрут по реестру', async ({ page, request }) => {
  await login(page, USERS.admin)
  const schemas = new SchemasPage(page)
  await schemas.open()

  await schemas.expandGroup(schemas.groupRow('Backend-разработчик'))
  await expect(schemas.versionRow('черновик')).toContainText('v2')
  await expect(schemas.versionRow('активная')).toContainText('v1')

  // «Ответственные»: чек-лист закрыт, но тип без реестра — переходный режим
  await schemas.versionRow('черновик').getByTestId('version-assessors').click()
  const registry = page.getByTestId('assessors-dialog')
  await expect(registry).toContainText('Чек-лист готовности к активации')
  await expect(registry).toContainText('Переходный режим')
  await expect(registry.locator('.pi-times-circle')).toHaveCount(0)

  // назначить оценщика soft: реестр версии заполнен — переходный режим уходит
  await registry.getByTestId('assessors-pick').click()
  await page.getByRole('option', { name: 'Логинов Пётр' }).click()
  await page.keyboard.press('Escape')
  await registry.getByTestId('assessors-assign').click()
  await expect(registry.getByRole('row').filter({ hasText: 'Логинов Пётр' })).toContainText('активен')
  await expect(registry).not.toContainText('Переходный режим')
  await page.screenshot({ path: 'e2e/screenshots/schema-lifecycle/01-registry.png' })

  // «Готова к активации» → статус «готова»; «Активировать» остаётся на месте
  await registry.getByTestId('mark-ready').click()
  await expect(schemas.versionRow('готова')).toContainText('v2')
  await page.keyboard.press('Escape')
  await expect(registry).toBeHidden()
  await schemas.versionRow('готова').getByRole('button', { name: 'Активировать' }).click()
  await schemas.confirmActivate()
  await expect(schemas.versionRow('активная')).toContainText('v2')
  await expect(schemas.versionRow('устаревшая')).toContainText('v1')

  // прежняя версия — в архив; из архива можно вернуть активной
  await schemas.versionRow('устаревшая').getByRole('button', { name: 'В архив' }).click()
  await schemas.dialog().getByRole('button', { name: 'В архив' }).click()
  await expect(schemas.versionRow('архивная')).toContainText('v1')
  await expect(schemas.versionRow('архивная').getByRole('button', { name: 'Вернуть активной' })).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/schema-lifecycle/02-lifecycle.png', fullPage: true })

  // маршрутизация по реестру: новая сессия Гриценко шлёт soft-оценку назначенному
  // Логинову, а не орг-руклю (Самородскому); hard — по-прежнему по орг-структуре
  const auth = await adminAuth(request)
  const grischenko = await employeeId(request, 'gritsenko_o_v@itgri.ru')
  await resetFreshSessions(request, auth, grischenko) // preflight-спек мог открыть ей сессию
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: grischenko, goal: 'regular', reason: 'e2e: маршрут по реестру' } })
  expect(launched.status()).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  await login(page, { email: 'loginov_p_a@itgri.ru', role: 'line-manager' })
  const mine = (await (await request.get('/api/v1/assignments/mine', { headers: apiAuth() })).json()) as
    { kind: string; subject?: { id: number }; context?: { assessment_session_id?: number; matrix_kind?: string } }[]
  const softTasks = mine.filter((a) => a.kind === 'competency-manager'
    && a.context?.assessment_session_id === sessionId && a.context?.matrix_kind === 'soft')
  expect(softTasks).toHaveLength(1)
  expect(softTasks[0].subject?.id).toBe(grischenko)
})

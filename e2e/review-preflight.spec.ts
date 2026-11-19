import { expect, test } from '@playwright/test'
import { USERS } from './helpers'
import { adminAuth, employeeId, login } from './helpers'

test.describe('Гейты ревью по ассесментам (change 5)', () => {
  test('старт ревью через preflight: находки, решения, цикл стартует сессиями review', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const maslov = await employeeId(request, 'loginov_p_a@itgri.ru')
    // чистим сессии Маслова (reset-контракт) — он получит run
    const sessions = await (await request.get(
      `/api/v1/competencies/employees/${maslov}/assessment-sessions`, { headers: auth })).json()
    for (const s of (sessions as { id: number; status: string }[])
      .filter((x) => x.status === 'open')) {
      await request.delete(`/api/v1/competencies/assessment-sessions/${s.id}`,
        { headers: auth, params: { hard: true } })
    }

    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: /Тестовый цикл · preparation/ }).click()

    // клик «Начать сбор ачивок» → preflight-диалог с находками
    await page.getByRole('button', { name: 'Начать сбор ачивок' }).click()
    const dialog = page.getByTestId('preflight-dialog')
    await expect(dialog).toBeVisible()
    // хвост Дзюбы (открытая сессия сида) подсвечен
    await expect(dialog.getByText(/открыта:/).first()).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/preflight/01-dialog.png', fullPage: true })

    // старт с предзаполненными решениями (suggested)
    await page.getByTestId('preflight-start').click()
    await expect(page.getByText('Стадия: Сбор ачивок')).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/preflight/02-started.png', fullPage: true })

    // Маслов (run) получил сессию цель review; у Дзюбы (notify) — не создана новая
    const maslovSessions = await (await request.get(
      `/api/v1/competencies/employees/${maslov}/assessment-sessions`, { headers: auth })).json()
    expect((maslovSessions as { goal: string }[]).some((s) => s.goal === 'review')).toBe(true)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const dzubaSessions = await (await request.get(
      `/api/v1/competencies/employees/${dzuba}/assessment-sessions`, { headers: auth })).json()
    expect((dzubaSessions as { goal: string }[]).filter((s) => s.goal === 'review').length)
      .toBe(0)
  })

  test('конфликт ручного запуска: 409 → force_close закрывает прежнюю и запускает новую', async ({ request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const r1 = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: dzuba, goal: 'regular' },
    })
    expect(r1.status()).toBe(409)
    expect(((await r1.json()) as { detail: string }).detail).toContain('conflict_resolution')
    const r2 = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth,
      data: { employee_id: dzuba, goal: 'regular', reason: 'e2e',
              conflict_resolution: 'force_close' },
    })
    expect(r2.status()).toBe(201)
  })
})

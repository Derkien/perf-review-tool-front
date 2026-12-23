import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

const rows = [
  { id: 1, employee_id: 6, employee: 'Дзюба Владимир', grade: 'Основной 1', salary: 100000,
    proposed_pct: 15, proposed_salary: null, target_grade: 'Старший 1',
    rationale: 'закрыл эпик', status: 'submitted', nominator: 'Лидеров Лид',
    warnings: [], decision_comment: '', created_at: '2026-12-01' },
  { id: 2, employee_id: 7, employee: 'Фронтович Фёдор', grade: 'Старший 1', salary: 180000,
    proposed_pct: null, proposed_salary: 210000, target_grade: null,
    rationale: 'менторит джунов', status: 'approved', nominator: 'Другов Друг',
    warnings: ['период с последнего повышения меньше года'], decision_comment: '', created_at: '2026-12-01' },
  { id: 3, employee_id: 8, employee: 'Отложенцев Олег', grade: 'Основной 2', salary: 140000,
    proposed_pct: 10, proposed_salary: null, target_grade: null,
    rationale: 'ждём бюджет', status: 'deferred', nominator: 'Лидеров Лид',
    warnings: [], decision_comment: '', created_at: '2026-12-02' },
]

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },  // окно причины читает справочник
  reviewsApi: { publicSettings: vi.fn(async () => ({ grades: ['Основной 1', 'Старший 1'] })) },
  staffApi: { listEmployees: vi.fn(async () => []) },
  decisionsApi: {
    listNominations: vi.fn(async () => rows),
    createNomination: vi.fn(async () => ({ id: 3, warnings: [] })),
    patchNomination: vi.fn(async () => ({ id: 1, status: 'approved' })),
    exportNominations: vi.fn(async () => new Blob(['x'])),
  },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import NominationsView from '../src/views/NominationsView.vue'
import { decisionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage(permissions = ['ROLE_R_STAFF', 'ROLE_U_NOMINATION', 'ROLE_C_NOMINATION']) {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@itgri.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions, has_subordinates: false,
  } as any
  return mount(NominationsView, { global: { stubs: { teleport: true } } })
}

describe('NominationsView: решение в «Действиях», тег — индикация (02-TABLES)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Т12: старт на «Подана» — открытые в таблице, решения по своим плашкам; порядок — ответ сервера', async () => {
    const w = mountPage()
    await settle()
    // первый запрос — весь список без status (срез делает плашка, порядок — сервер)
    expect(decisionsApi.listNominations).toHaveBeenCalledWith()
    const chip = w.find('[data-testid="nomination-fchip-submitted"]')
    expect(chip.attributes('aria-pressed')).toBe('true')
    const rows = () => w.findAll('[data-testid="nominations"] tbody tr').map((r) => r.text())
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toContain('Дзюба')
    // порядок — как отдал сервер (поданные первыми, по возникновению)
    await chip.trigger('click')
    await settle()
    expect(rows()[0]).toContain('Дзюба')
    expect(rows()[1]).toContain('Фронтович')
    expect(rows()[2]).toContain('Отложенцев')
  })

  it('пусто под «Подана» — сказано, что делать (К5)', async () => {
    ;(decisionsApi.listNominations as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      [rows[1], rows[2]])
    const w = mountPage()
    await settle()
    expect(w.find('[data-testid="nominations-empty"]').text())
      .toContain('Поданных номинаций нет')
    expect(w.find('[data-testid="nominations-empty"]').text())
      .toContain('+ Номинация')
  })

  it('тег статуса — не кнопка: клик по нему не решает номинацию', async () => {
    const w = mountPage()
    await settle()
    const statusTag = w.find('[data-testid="nominations"] tbody tr').find('.p-tag')
    await statusTag.trigger('click')
    expect(decisionsApi.patchNomination).not.toHaveBeenCalled()
  })

  it('решение — иконками в «Действиях»: одобрить/отклонить уходят в patch и перечитывают список', async () => {
    const w = mountPage()
    await settle()
    await w.find('[data-testid="nomination-approve-1"]').trigger('click')
    expect(decisionsApi.patchNomination).toHaveBeenCalledWith(1,
      { status: 'approved', reason: '', comment: '' })
    expect(decisionsApi.listNominations).toHaveBeenCalledTimes(2)
    // отклонение — с причиной (Ф6): окно, пресет + комментарий в теле
    await w.find('[data-testid="nomination-reject-1"]').trigger('click')
    await settle()
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    await dialog.vm.$emit('confirm', { reason: 'Не подтверждена результатами цикла', comment: 'итоги' })
    await settle()
    expect(decisionsApi.patchNomination).toHaveBeenLastCalledWith(1,
      { status: 'rejected', reason: 'Не подтверждена результатами цикла', comment: 'итоги' })
  })

  // «Отложена» была достижима скрытым циклом по тегу статуса — остаётся действием строки
  it('«Отложить» — третьей иконкой: окно причины, patch со статусом deferred; отложенной её не предлагают', async () => {
    const w = mountPage()
    await settle()
    await w.find('[data-testid="nomination-defer-1"]').trigger('click')
    await settle()
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    await dialog.vm.$emit('confirm', { reason: 'Решено отложить до следующего цикла', comment: '' })
    await settle()
    expect(decisionsApi.patchNomination).toHaveBeenLastCalledWith(1,
      { status: 'deferred', reason: 'Решено отложить до следующего цикла', comment: '' })
    // отложенная — своё состояние: видна под своей плашкой (Т12), действий отложенной нет
    await w.find('[data-testid="nomination-fchip-deferred"]').trigger('click')
    await settle()
    const deferredRow = w.findAll('[data-testid="nominations"] tbody tr')
      .find((r) => r.text().includes('Отложенцев'))!
    expect(deferredRow.find('[data-testid="nomination-defer-3"]').exists()).toBe(false)
    expect(deferredRow.find('[data-testid="nomination-approve-3"]').exists()).toBe(true)
  })

  it('уже одобренной «Одобрить» не предлагают, «Отклонить» есть', async () => {
    const w = mountPage()
    await settle()
    // одобренная — закрытое состояние: видна под своей плашкой
    await w.find('[data-testid="nomination-fchip-approved"]').trigger('click')
    await settle()
    const approvedRow = w.findAll('[data-testid="nominations"] tbody tr')
      .find((r) => r.text().includes('Фронтович'))!
    expect(approvedRow.find('[data-testid="nomination-approve-2"]').exists()).toBe(false)
    expect(approvedRow.find('[data-testid="nomination-reject-2"]').exists()).toBe(true)
  })

  it('колонки с данными sortable; «Предложение» и «Обоснование» — нет', async () => {
    const w = mountPage()
    await settle()
    expect(w.findAll('[data-testid="nominations"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Сотрудник', 'Грейд', 'Оклад', 'Номинатор', 'Риск', 'Статус'])
    expect(w.find('[data-testid="nominations"] thead').text()).not.toContain('⚠')
  })

  it('статус — быстрые фильтры плашками с числом внутри блока фильтров таблицы', async () => {
    const w = mountPage()
    await settle()
    const quick = w.find('[data-testid="nominations"] .app-table-filters')
    expect(quick.exists()).toBe(true)
    expect(quick.text()).toContain('подана · 1')
    expect(quick.text()).toContain('одобрена · 1')
    // «Подана» отжата, «Одобрена» нажата — список сужен до одобренных
    await w.find('[data-testid="nomination-fchip-submitted"]').trigger('click')
    await w.find('[data-testid="nomination-fchip-approved"]').trigger('click')
    await settle()
    const text = w.find('[data-testid="nominations"] tbody').text()
    expect(text).toContain('Фронтович')
    expect(text).not.toContain('Дзюба')
  })

  it('без права решения колонки «Действия» нет', async () => {
    const w = mountPage(['ROLE_R_STAFF'])
    await settle()
    expect(w.findAll('[data-testid="nominations"] th').map((c) => c.text().trim()))
      .not.toContain('Действия')
    expect(w.find('[data-testid="nomination-approve-1"]').exists()).toBe(false)
  })
})

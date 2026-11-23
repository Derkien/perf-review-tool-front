import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import CompetencySchemasTab from '../src/components/CompetencySchemasTab.vue'

// change 4: реестр оценщиков и ЖЦ версии. Мокается только API-слой —
// клики проверяются по уходящим запросам с точными id. Данные фабрик моков —
// через vi.hoisted (сами vi.mock поднимаются выше импортов).
const { ask, versions, readiness } = vi.hoisted(() => ({
  ask: vi.fn(async () => true),
  versions: [
    { id: 31, version: 1, status: 'archived', items_count: 4, created_at: '2026-08-01T10:00:00' },
    { id: 32, version: 2, status: 'deprecated', items_count: 4, created_at: '2026-09-01T10:00:00' },
    { id: 33, version: 3, status: 'active', items_count: 4, created_at: '2026-10-01T10:00:00' },
    { id: 34, version: 4, status: 'ready', items_count: 4, created_at: '2026-11-01T10:00:00' },
    { id: 35, version: 5, status: 'draft', items_count: 4, created_at: '2026-11-02T10:00:00' },
  ],
  readiness: { checks: { items_imported: true, norms_filled: true, assessors_assigned: true,
    no_fired_assessors: true }, ready: true, types: ['soft'], assessors: { soft: [] },
    org_fallback_types: ['soft'] },
}))

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))

vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  competencyTypesApi: { all: vi.fn(async () => []) },
  staffApi: { listEmployees: vi.fn(async () => [{ id: 5, full_name: 'Логинов Пётр' }]) },
  competenciesApi: {
    schemas: vi.fn(async () => ({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions },
    ] })),
    schemaReadiness: vi.fn(async () => readiness),
    markSchemaReady: vi.fn(async () => ({ id: 35, status: 'ready' })),
    activateSchema: vi.fn(async () => ({ id: 34, status: 'active' })),
    archiveSchema: vi.fn(async () => ({ id: 32, status: 'archived' })),
    assignAssessors: vi.fn(async () => ({ added: 1 })),
    removeAssessor: vi.fn(async () => ({ removed: true })),
    copyAssessors: vi.fn(async () => ({ copied: 0 })),
    matrixItems: vi.fn(async () => []), schemaDemo: vi.fn(), schemaTemplate: vi.fn(),
    schemaExport: vi.fn(), previewSchemaImport: vi.fn(), applySchemaImport: vi.fn(),
    deleteSchemaDraft: vi.fn(async () => ({ ok: true })),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { competenciesApi, staffApi } from '../src/api/endpoints'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

/** строка таблицы версий с текстом статуса (expansion рендерится только у раскрытой группы) */
function versionRow(w: ReturnType<typeof mount>, statusText: string) {
  return w.findAll('.versions-table tr').find((r) => r.text().includes(statusText))!
}

describe('CompetencySchemasTab: ЖЦ версии и реестр оценщиков (change 4)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  async function mountExpanded() {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('.p-datatable-row-toggle-button').trigger('click')
    await settle()
    return w
  }

  it('ready-версия активируется: «Готова к активации» не прячет кнопку (регрессия тупика)', async () => {
    const w = await mountExpanded()
    // до фикса кнопка была только у draft — ready-версия застревала навсегда
    const ready = versionRow(w, 'готова')
    expect(ready.find('[data-testid="version-activate"]').exists()).toBe(true)
    await ready.find('[data-testid="version-activate"]').trigger('click')
    await settle()
    expect(competenciesApi.activateSchema).toHaveBeenCalledWith(34)
    // у активной версии кнопок активации/возврата нет
    expect(versionRow(w, 'активная').find('[data-testid="version-activate"]').exists()).toBe(false)
  })

  it('архивная и устаревшая: «Вернуть активной»; устаревшую — в архив', async () => {
    const w = await mountExpanded()
    expect(versionRow(w, 'архивная').find('[data-testid="version-reactivate"]').exists()).toBe(true)
    await versionRow(w, 'архивная').find('[data-testid="version-reactivate"]').trigger('click')
    await settle()
    expect(competenciesApi.activateSchema).toHaveBeenCalledWith(31)
    await versionRow(w, 'устаревшая').find('[data-testid="version-archive"]').trigger('click')
    await settle()
    expect(competenciesApi.archiveSchema).toHaveBeenCalledWith(32)
  })

  it('реестр: чек-лист готовности, назначение и копирование — запросы с id версии', async () => {
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="assessors-dialog"]')
    expect(dialog.text()).toContain('Чек-лист готовности к активации')
    expect(dialog.text()).toContain('Переходный режим')  // тип без реестра — орг-маршрутизация
    expect(staffApi.listEmployees).toHaveBeenCalled()  // список для назначения — лениво
    expect(w.find('[data-testid="mark-ready"]').attributes('disabled')).toBeUndefined()

    // MultiSelect-оверлей в jsdom не открывается — выбор подставляем в состояние,
    // проверяем уходящий запрос: (версия, тип, id сотрудников)
    ;(w.vm as any).assessorsPick = [5]
    await settle()  // кнопка «Назначить» включается после перерисовки
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(35, 'soft', [5])

    await w.findAll('button').find((b) => b.text().includes('Скопировать с предыдущей'))!.trigger('click')
    await settle()
    expect(competenciesApi.copyAssessors).toHaveBeenCalledWith(35, 34)  // предыдущая = v4
  })

  it('«Готова к активации»: клик шлёт mark-ready; неготовая по чек-листу — disabled', async () => {
    (competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...readiness, ready: false,
      checks: { ...readiness.checks, no_fired_assessors: false },
      assessors: { soft: [{ employee_id: 9, name: 'Уволенный У.', email: 'u@x.ru',
                            active: false, needs_replacement: true }] },
      org_fallback_types: [] })
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(w.text()).toContain('требует замены')
    expect(w.find('[data-testid="mark-ready"]').attributes('disabled')).toBeDefined()

    // убираем уволенного → чек-лист закрыт → mark-ready уходит с id черновика
    await w.find('button[aria-label="Убрать"]').trigger('click')
    await settle()
    expect(competenciesApi.removeAssessor).toHaveBeenCalledWith(35, 'soft', 9)
    ;(competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mockResolvedValue(readiness)
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    await w.find('[data-testid="mark-ready"]').trigger('click')
    await settle()
    expect(competenciesApi.markSchemaReady).toHaveBeenCalledWith(35)
  })
})

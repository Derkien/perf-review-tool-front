import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// change 4: реестр оценщиков и ЖЦ версии. Мокается только API-слой — клики
// проверяются по уходящим запросам с точными id.
const { ask, toastAdd, versions, readyAll, notReady, noEffects } = vi.hoisted(() => {
  const v = (id: number, version: number, status: string, extra: Record<string, unknown> = {}) =>
    ({ id, version, status, items_count: 4, created_at: '2026-11-01T10:00:00', ...extra })
  return {
    ask: vi.fn(async () => true),
    toastAdd: vi.fn(),
    noEffects: { assignments_created: 0, assignments_cancelled: 0,
      acting_changed: [], spares_added: 0 },
    versions: [
      v(31, 1, 'archived', { ready: true }),
      v(32, 2, 'deprecated', { ready: true }),
      v(33, 3, 'active'),
      v(34, 4, 'ready', { ready: true }),
      v(35, 5, 'draft', { ready: false, failed_checks: ['assessors_assigned'] }),
    ],
    readyAll: { checks: { items_imported: true, norms_filled: true, assessors_assigned: true,
      no_fired_assessors: true }, ready: true, types: ['soft'], assessors: { soft: [] },
      open_sessions: [], candidates: { soft: [{ employee_id: 5, full_name: 'Логинов Пётр' }] } },
    notReady: { checks: { items_imported: true, norms_filled: true, assessors_assigned: false,
      no_fired_assessors: true }, ready: false, types: ['soft'], assessors: { soft: [] },
      open_sessions: [], candidates: {} },
  }
})

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))

vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  competencyTypesApi: { all: vi.fn(async () => []) },
  competenciesApi: {
    schemas: vi.fn(async () => ({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions },
    ] })),
    schemaReadiness: vi.fn(async () => readyAll),
    markSchemaReady: vi.fn(async () => ({ id: 35, status: 'ready' })),
    activateSchema: vi.fn(async () => ({ id: 34, status: 'active' })),
    archiveSchema: vi.fn(async () => ({ id: 32, status: 'archived' })),
    // следствие правки для открытых сессий приходит с каждым ответом реестра
    assignAssessors: vi.fn(async () => ({ added: 1, ...noEffects })),
    removeAssessor: vi.fn(async () => ({ removed: true, ...noEffects })),
    copyAssessors: vi.fn(async () => ({ copied: 2, already: 0, source_total: 2, skipped_no_right: 0 })),
    matrixItems: vi.fn(async () => []), schemaDemo: vi.fn(), schemaTemplate: vi.fn(),
    schemaExport: vi.fn(), previewSchemaImport: vi.fn(), applySchemaImport: vi.fn(),
    deleteSchemaDraft: vi.fn(async () => ({ ok: true })),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CompetencySchemasTab from '../src/components/CompetencySchemasTab.vue'
import { competenciesApi } from '../src/api/endpoints'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

type Wrapper = ReturnType<typeof mount>
/** строка версии в общей таблице — со статусом (строки-заголовки групп статуса не несут) */
function versionRow(w: Wrapper, statusText: string) {
  return w.findAll('[data-testid="schemas-table"] tr')
    .filter((r) => r.find('[data-testid="schema-status"]').exists())
    .find((r) => r.text().includes(statusText))!
}

const dialog = (w: Wrapper) => w.find('[data-testid="assessors-dialog"]')
/** строка результата правки реестра — в самом (открытом) окне, не тост */
const notice = (w: Wrapper) => w.find('[data-testid="registry-notice"]')

describe('CompetencySchemasTab: ЖЦ версии и реестр оценщиков (change 4)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  /** все версии — в одной таблице, без раскрытия группы */
  async function mountExpanded() {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true } } })
    await settle()
    return w
  }

  it('«Активировать» — только у готовой версии (черновик проходит «Готова к активации»)', async () => {
    const w = await mountExpanded()
    // регрессия тупика: после «Готова к активации» кнопка не должна пропадать
    const ready = versionRow(w, 'готова')
    expect(ready.find('[data-testid="version-activate"]').attributes('disabled')).toBeUndefined()
    await ready.find('[data-testid="version-activate"]').trigger('click')
    await settle()
    expect(competenciesApi.activateSchema).toHaveBeenCalledWith(34)
    // у черновика и активной версии действия активации нет
    expect(versionRow(w, 'черновик').find('[data-testid="version-activate"]').exists()).toBe(false)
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

  it('неготовая версия: возврат активной недоступен с причиной (кейс «сломанной V2»)', async () => {
    // активировали → откатились → удалили последнего ответственного: повторная
    // активация не предлагается, пока чек-лист не закрыт
    const broken = [
      { id: 31, version: 1, status: 'archived', items_count: 4, created_at: '2026-11-01T10:00:00',
        ready: true },
      { id: 32, version: 2, status: 'deprecated', items_count: 4, created_at: '2026-11-02T10:00:00',
        ready: false, failed_checks: ['assessors_assigned'] },
      { id: 33, version: 3, status: 'active', items_count: 4, created_at: '2026-11-03T10:00:00' },
    ]
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: false, versions: broken }] })
    const w = await mountExpanded()
    const btn = versionRow(w, 'устаревшая').find('[data-testid="version-reactivate"]')
    expect(btn.attributes('disabled')).toBeDefined()
  })

  it('реестр: непокрытый тип — незакрытый пункт; после назначения окно остаётся открытым', async () => {
    ;(competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mockResolvedValueOnce(notReady)
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(dialog(w).text()).toContain('Чек-лист готовности к активации')
    // непокрытый тип — незакрытый пункт чек-листа, назван по имени; «переходного режима» нет
    expect(dialog(w).find('[data-testid="readiness-line"]').text())
      .toContain('Чек-лист готовности к активации не закрыт: Ответственные назначены по типам — soft')
    expect(dialog(w).text()).not.toContain('Переходный режим')
    expect(w.find('[data-testid="mark-ready"]').attributes('disabled')).toBeDefined()

    // MultiSelect-оверлей в jsdom не открывается — выбор подставляем в состояние,
    // проверяем уходящий запрос: (версия, тип, id сотрудников)
    ;(w.vm as any).assessorsPick = [5]
    await settle()
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(35, 'soft', [5])
    // заказчик 11.12: окно не закрывается — результат виден сразу; список и
    // чек-лист перечитаны на месте; ничего не сменилось — так и сказано
    expect(dialog(w).exists()).toBe(true)
    expect(competenciesApi.schemaReadiness).toHaveBeenCalledTimes(2)
    // результат — строкой в самом окне: тосты поверх открытого окна складываются
    // стопкой и перекрывают его шапку (поймано на скриншотах e2e 11.12)
    expect(notice(w).text()).toContain('Действующие на открытых сессиях не менялись.')
    expect((w.vm as any).registryNotice.severity).toBe('info')
    expect(toastAdd).not.toHaveBeenCalled()
    // следствие относится к типу, который правили: при смене типа строка уходит
    ;(w.vm as any).assessorsType = 'hard'
    await settle()
    expect(notice(w).exists()).toBe(false)
  })

  it('назначение сменило действующего на открытых сессиях — строка в окне называет сессию, тип и кто → кто', async () => {
    // заказчик 11.12: правка реестра выглядела так, будто ничего не произошло.
    // Имена — из ответа: в кадровом списке фронта (одни активные) есть только
    // Логинов, остальных там нет — по id строка показала бы «#6», «#7»
    ;(competenciesApi.assignAssessors as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      added: 1, assignments_created: 1, assignments_cancelled: 1, spares_added: 0,
      acting_changed: [{ session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис',
        type_code: 'soft', former_employee_id: 5, former_employee_name: 'Логинов Пётр',
        acting_employee_id: 6, acting_employee_name: 'Смирнов Сергей' }] })
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    ;(w.vm as any).assessorsPick = [6]
    await settle()
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(notice(w).text()).toContain('Действующий сменился: сессия #2 (Бэкендов Борис), soft: '
      + 'Логинов Пётр → Смирнов Сергей. Задания пересозданы, уведомления отправлены.')
    // задания пересозданы — предупреждением, а не «всё прошло успешно»
    expect((w.vm as any).registryNotice.severity).toBe('warn')
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it('диалог ответственных: после версии другого типа — тип и список из загруженного чек-листа, не «Нет данных»', async () => {
    // регрессия приёмки 08.12: тип брался из чек-листа ранее открытой версии
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const w = await mountExpanded()
    const softPeople = [{ employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false }]
    const hardPeople = [{ employee_id: 9, name: 'Гриценко Ольга', email: 'g@itgri.ru', needs_replacement: false }]
    readiness.mockResolvedValueOnce({ ...readyAll, assessors: { soft: softPeople } })
    await versionRow(w, 'активная').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(dialog(w).text()).toContain('Логинов Пётр')

    ;(w.vm as any).assessorsVisible = false
    await settle()
    readiness.mockResolvedValueOnce({ ...readyAll, types: ['hard'], assessors: { hard: hardPeople } })
    await versionRow(w, 'готова').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(dialog(w).find('[data-testid="assessors-type"]').text()).toBe('hard')
    expect(dialog(w).text()).toContain('Гриценко Ольга')
    expect(dialog(w).text()).not.toContain('Нет данных')
  })

  it('порядок назначения — приоритет: номера; первый способный — «действующий в новых сессиях»', async () => {
    // change assessment-session-responsibles (D8): список — порядок назначения,
    // фронт нумерует и подписывает роли; неспособный первый действующим не станет
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru',
        needs_replacement: false, no_right: true },
      { employee_id: 6, name: 'Смирнов Сергей', email: 's@itgri.ru',
        needs_replacement: false, no_right: false },
      { employee_id: 7, name: 'Ковалёв Тимур', email: 'k@itgri.ru',
        needs_replacement: false, no_right: false },
    ] } }))
    try {
      const w = await mountExpanded()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      const rows = dialog(w).findAll('tbody tr')
      expect(rows).toHaveLength(3)
      // номера — по порядку списка
      expect(rows[0]!.text()).toContain('1.')
      expect(rows[2]!.text()).toContain('3.')
      // действующий в новых сессиях — первый СПОСОБНЫЙ (Смирнов), не Логинов без права
      expect(rows[1]!.text()).toContain('действующий в новых сессиях')
      expect(rows[0]!.text()).toContain('запасной')
      expect(rows[2]!.text()).toContain('запасной')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('реестр: убрать оценщика — модалка с ФИО; отказ не шлёт запрос, подтверждение шлёт', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false }] } }))
    try {
      const w = await mountExpanded()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      const remove = dialog(w).find('button[aria-label="Убрать"]')
      expect(remove.exists()).toBe(true)
      ask.mockResolvedValueOnce(null as unknown as boolean)
      await remove.trigger('click')
      await settle()
      expect(competenciesApi.removeAssessor).not.toHaveBeenCalled()
      const [question] = ask.mock.calls[0] as unknown as [{ header: string; message: string }]
      expect(question.header).toBe('Убрать из оценщиков')
      expect(question.message).toContain('Кого: Логинов Пётр')
      // последствия до нажатия — по роли в списке: он единственный способный, действующий
      expect(question.message).toContain('Он действующий: на открытых сессиях')
      ask.mockResolvedValueOnce(true)
      await remove.trigger('click')
      await settle()
      expect(competenciesApi.removeAssessor).toHaveBeenCalledWith(35, 'soft', 5)
      // результат — строкой в окне, тостами не перекрывается
      expect(notice(w).text()).toContain('Действующие на открытых сессиях не менялись.')
      expect(toastAdd).not.toHaveBeenCalled()
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('убрать неспособного — подтверждение предупреждает: на сессии он может быть действующим «под угрозой»', async () => {
    // живой показ 11.12: неспособному писали «он запасной, ничего не меняется»,
    // хотя на открытой сессии он был действующим — правка реестра сменила действующего
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Смирнов Сергей', email: 's@itgri.ru', needs_replacement: false },
      { employee_id: 8, name: 'Ковалёв Тимур', email: 'k@itgri.ru',
        needs_replacement: false, no_right: true }] } }))
    try {
      const w = await mountExpanded()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      ask.mockResolvedValueOnce(null as unknown as boolean)
      await dialog(w).findAll('button[aria-label="Убрать"]')[1]!.trigger('click')
      await settle()
      const [question] = ask.mock.calls[0] as unknown as [{ message: string }]
      expect(question.message).toContain('Кого: Ковалёв Тимур')
      expect(question.message).toContain('Он не может оценивать этот тип')
      expect(question.message).not.toContain('Он запасной')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('копирование: успех, «уже скопировано», «нечего копировать» — ноль не выдаётся за успех; окно остаётся открытым', async () => {
    const copy = competenciesApi.copyAssessors as ReturnType<typeof vi.fn>
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const pressCopy = async () => {
      await w.findAll('button').find((b) => b.text().includes('Скопировать с предыдущей'))!.trigger('click')
      await settle()
    }
    await pressCopy()
    expect(copy).toHaveBeenCalledWith(35, 34)  // предыдущая = v4
    // серьёзность — по состоянию: классы PrimeVue в jsdom не грузятся
    expect((w.vm as any).registryNotice.severity).toBe('success')
    expect(notice(w).text()).toContain('Скопировано ответственных: 2')
    // перенесённый список виден на месте — без повторного открытия
    expect(dialog(w).exists()).toBe(true)

    copy.mockResolvedValueOnce({ copied: 0, already: 2, source_total: 2 })
    await pressCopy()
    expect((w.vm as any).registryNotice.severity).toBe('info')     // повторный клик — не «успех с нулём»
    expect(notice(w).text()).toContain('Уже скопировано')

    copy.mockResolvedValueOnce({ copied: 0, already: 0, source_total: 0 })
    await pressCopy()
    expect((w.vm as any).registryNotice.severity).toBe('warn')
    expect(notice(w).text()).toContain('Нечего копировать')
  })

  it('«Готова к активации»: неготовая — disabled; готовая — запрос, окно закрывается', async () => {
    ;(competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mockResolvedValueOnce(notReady)
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="mark-ready"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="assessors-dialog"]').find('.p-dialog-close-button').trigger('click')
    await settle()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    await w.find('[data-testid="mark-ready"]').trigger('click')
    await settle()
    expect(competenciesApi.markSchemaReady).toHaveBeenCalledWith(35)
    expect(dialog(w).exists()).toBe(false)
  })

  it('кнопка реестра есть у версии любого статуса: активная, устаревшая, архивная', async () => {
    const w = await mountExpanded()
    // раньше активной версии кнопки не было вовсе — деактивированного оценщика
    // нельзя было заменить на живой схеме
    for (const statusText of ['активная', 'устаревшая', 'архивная']) {
      expect(versionRow(w, statusText).find('[data-testid="version-assessors"]').exists()).toBe(true)
    }
  })

  it('архивная версия: реестр только для чтения — записка, таблица; формы назначения нет', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockResolvedValueOnce({ ...readyAll, assessors: { soft: [
      { employee_id: 7, name: 'Уволенный У.', email: 'u@itgri.ru', needs_replacement: true }] } })
    try {
      const w = await mountExpanded()
      await versionRow(w, 'архивная').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      expect(dialog(w).exists()).toBe(true)
      expect(w.find('[data-testid="assessors-readonly-note"]').text())
        .toContain('Архивная версия — ответственные доступны только для чтения')
      // таблица с пометкой «требует замены» на месте
      expect(dialog(w).text()).toContain('требует замены')
      // формы и действия изменений скрыты
      expect(w.find('[data-testid="assessors-assign"]').exists()).toBe(false)
      expect(w.find('[data-testid="assessors-pick"]').exists()).toBe(false)
      expect(dialog(w).find('button[aria-label="Убрать"]').exists()).toBe(false)
      expect(dialog(w).text()).not.toContain('Скопировать с предыдущей версии')
      expect(dialog(w).text()).not.toContain('Готова к активации')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('назначенный без права разметки — отдельная пометка вместо «активен»', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockResolvedValueOnce({ ...readyAll, assessors: { soft: [
      { employee_id: 4, name: 'Ковалёв Тимур', email: 'k@itgri.ru', active: true,
        needs_replacement: false, no_right: true }] } })
    try {
      const w = await mountExpanded()
      await versionRow(w, 'активная').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      // единое правило исполнителя: без права роли он не получает задания оценки
      expect(dialog(w).find('[data-testid="assessor-no-right"]').text()).toBe('нет права разметки')
      expect(dialog(w).text()).not.toContain('активен')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  // диалог реестра: готовность одной строкой, кого затронет правка, список — только
  // из способных (design реш. D13; change capability-before-list)
  it('готовность — одной строкой: закрытые пункты места не занимают', async () => {
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(dialog(w).find('[data-testid="readiness-line"]').text())
      .toContain('Чек-лист готовности к активации закрыт — версия готова.')
    expect(dialog(w).find('.failed-list').exists()).toBe(false)
  })

  it('открытые сессии версии — с их действующими: понятно, кого затронет правка', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    readiness.mockResolvedValueOnce({ ...readyAll, open_sessions: [
      { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис',
        acting_employee_id: 5, acting_name: 'Логинов Пётр', at_risk: false },
      { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор',
        acting_employee_id: null, acting_name: null, at_risk: true },
    ] })
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const block = dialog(w).find('[data-testid="registry-open-sessions"]')
    expect(block.text()).toContain('Открытых сессий по версии: 2')
    expect(block.text()).toContain('Бэкендов Борис')
    expect(block.text()).toContain('действует: Логинов Пётр')
    expect(block.text()).toContain('Дзюба Виктор')
    expect(block.text()).toContain('под угрозой срыва')
    // сотрудник — ссылкой в карточку с его сессией
    expect(block.find('[to="/staff/7?session=2"]').exists()).toBe(true)
  })

  it('открытых сессий больше пяти — пять строк и ссылка в реестр; нет — сказано, что правка коснётся только новых', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    readiness.mockResolvedValueOnce({ ...readyAll, open_sessions: Array.from({ length: 7 }, (_, i) => ({
      session_id: i + 1, employee_id: i + 10, employee_name: `Тестов Тест №${i + 1}`,
      acting_employee_id: 5, acting_name: 'Логинов Пётр', at_risk: false })) })
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const block = dialog(w).find('[data-testid="registry-open-sessions"]')
    expect(block.findAll('.open-session')).toHaveLength(5)
    expect(block.find('[data-testid="registry-open-sessions-more"]').text())
      .toContain('и ещё 2 — в реестре сессий')

    // другая версия — своё состояние: сессий нет
    ;(w.vm as any).assessorsVisible = false
    await settle()
    await versionRow(w, 'готова').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const empty = dialog(w).find('[data-testid="registry-open-sessions"]')
    expect(empty.text()).toContain('Открытых сессий по версии: 0')
    expect(empty.text()).toContain('правка коснётся только новых сессий')
  })

  it('список назначения — только способные (кандидаты готовности); кандидатов нет — где выдать право', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect((w.vm as any).candidateOptions).toEqual([{ label: 'Логинов Пётр', value: 5 }])
    expect(w.find('[data-testid="assessors-no-candidates"]').exists()).toBe(false)

    readiness.mockResolvedValueOnce({ ...readyAll, candidates: {} })
    ;(w.vm as any).assessorsVisible = false
    await settle()
    await versionRow(w, 'готова').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect((w.vm as any).candidateOptions).toEqual([])
    expect(w.find('[data-testid="assessors-no-candidates"]').text())
      .toContain('нет сотрудников с правом роли — назначьте роль в «Пользователи и роли»')
  })

  it('пока реестр грузится — загрузка, не «Нет данных»; ошибка запроса — явное состояние', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    let fail!: (e: unknown) => void
    readiness.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }) as never)
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle(5)
    expect(readiness).toHaveBeenCalledWith(35)
    expect(dialog(w).find('[data-testid="registry-loading"]').exists()).toBe(true)
    expect(dialog(w).text()).not.toContain('Нет данных')
    fail(new Error('boom'))
    await settle()
    expect(dialog(w).find('[data-testid="registry-loading"]').exists()).toBe(false)
    expect(dialog(w).find('[data-testid="registry-error"]').text()).toContain('Не удалось загрузить реестр версии')
  })

  it('перенос называет число пропущенных без права — предупреждением, не успехом', async () => {
    const copy = competenciesApi.copyAssessors as ReturnType<typeof vi.fn>
    copy.mockResolvedValueOnce({ copied: 1, already: 0, source_total: 2, skipped_no_right: 1 })
    const w = await mountExpanded()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    await w.findAll('button').find((b) => b.text().includes('Скопировать с предыдущей'))!.trigger('click')
    await settle()
    expect(notice(w).text()).toBe('Скопировано ответственных: 1. Пропущено без права оценки: 1')
    expect((w.vm as any).registryNotice.severity).toBe('warn')
  })
})

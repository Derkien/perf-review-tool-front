import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// change 4: реестр оценщиков и ЖЦ версии — в карточке матрицы (заказчик 16.12:
// разбор — в карточке, реестр — таблица). Путь настройки — на реестре.
// Мокается только API-слой — клики проверяются по уходящим запросам с точными id.
const { ask, toastAdd, versions, readyAll, notReady, noEffects, emptyImpact } = vi.hoisted(() => {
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
    // превью воздействия (change competency-assessor-reconfirmation): по умолчанию
    // ничего не затрагивает — тесты задают своё
    emptyImpact: () => ({ employee_id: 0, employee_name: 'Кто-то', active: true, types: { soft: {
      in_registry: true, capable: true, open_assignments: [], confirmed_sides: [], restorable: [],
      not_restorable: [], capable_left: [{ employee_id: 6, full_name: 'Смирнов Сергей' }],
      no_one_left: false, stuck_sessions: [] } } }),
  }
})

// адрес — реактивный, как настоящий route: карточка слушает ?registry (ссылки на
// реестр ответственных версии), а расходование параметра идёт через router.replace
const { routeMock, routerReplace, routerPush } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin', query: {} as Record<string, string> }),
    routerReplace: vi.fn(async () => undefined),
    routerPush: vi.fn(async () => undefined),
  }
})

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
  useRoute: () => routeMock,
}))

vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  competencyTypesApi: { all: vi.fn(async () => []) },
  competenciesApi: {
    schemas: vi.fn(async () => ({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions },
    ] })),
    // путь настройки (шаг 2) читает покрытие схем вместе с обзором
    schemasCoverage: vi.fn(async () => []),
    schemaReadiness: vi.fn(async () => readyAll),
    markSchemaReady: vi.fn(async () => ({ id: 35, status: 'ready' })),
    activateSchema: vi.fn(async () => ({ id: 34, status: 'active' })),
    archiveSchema: vi.fn(async () => ({ id: 32, status: 'archived' })),
    // следствие правки для открытых сессий приходит с каждым ответом реестра
    assignAssessors: vi.fn(async () => ({ added: 1, ...noEffects })),
    removeAssessor: vi.fn(async () => ({ removed: true, ...noEffects })),
    assessorImpact: vi.fn(async () => emptyImpact()),
    restoreConfirmations: vi.fn(async () => ({ restored: [], not_restored: [] })),
    copyAssessors: vi.fn(async () => ({ copied: 2, already: 0, source_total: 2, skipped_no_right: 0 })),
    matrixItems: vi.fn(async () => []), schemaDemo: vi.fn(), schemaTemplate: vi.fn(),
    schemaExport: vi.fn(), previewSchemaImport: vi.fn(), applySchemaImport: vi.fn(),
    deleteSchemaDraft: vi.fn(async () => ({ ok: true })),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { createPinia, setActivePinia } from 'pinia'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import CompetencySchemasTab from '../src/components/CompetencySchemasTab.vue'
import { competenciesApi, competencyTypesApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

/** карточка читает права (ссылка «Переходы» версии — за ROLE_R_AUDIT):
 *  без pinia/useAuth смонтирующий падает — своя авторизация в каждом тесте */
function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as any
  return auth
}
beforeEach(() => setActivePinia(createPinia()))

type Wrapper = ReturnType<typeof mount>
/** строка версии в таблице карточки — со статусом (строка кнопкой не является) */
function versionRow(w: Wrapper, statusText: string) {
  return w.findAll('[data-testid="matrix-versions"] tr')
    .filter((r) => r.find('[data-testid="schema-status"]').exists())
    .find((r) => r.text().includes(statusText))!
}

const dialog = (w: Wrapper) => w.find('[data-testid="assessors-dialog"]')
/** строка результата правки реестра — в самом (открытом) окне, не тост */
const notice = (w: Wrapper) => w.find('[data-testid="registry-notice"]')

describe('CompetencyMatrixCard: ЖЦ версии и реестр оценщиков (change 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  /** карточка матрицы пары (id любой её версии) */
  async function mountCard(id = 33) {
    const w = mount(CompetencyMatrixCard, {
      props: { matrixId: id },
      global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    return w
  }

  it('версии пары: активная — первой, остальные — по возрастанию номера (заказчик 16.12)', async () => {
    const w = await mountCard()
    const rows = w.findAll('[data-testid="matrix-versions"] tr')
      .filter((r) => r.find('[data-testid="schema-status"]').exists())
    expect(rows.map((r) => (r.text().match(/v(\d+)/) || [])[1])).toEqual(['3', '1', '2', '4', '5'])
    // шапка карточки: роль, тип, активная версия, черновик заметен
    expect(w.find('[data-testid="matrix-title"]').text()).toContain('Backend-разработчик')
    expect(w.find('[data-testid="matrix-active-tag"]').text()).toBe('активная v3')
    expect(w.find('[data-testid="draft-badge"]').text()).toBe('есть черновик')
    // стрелки возврата нет (ui-rules-guard): к реестру ведёт крошка-родитель каркаса
    expect(w.find('[data-testid="matrix-back"]').exists()).toBe(false)
  })

  // «Переходы» обещает журнал — без права чтения аудита его не показываем (D9)
  it('«Переходы» у версии — за правом ROLE_R_AUDIT: без права кнопки нет, с правом — есть', async () => {
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
    const no = await mountCard()
    expect(no.find('[data-testid^="version-transitions-"]').exists()).toBe(false)
    no.unmount()
    setAuth(['ROLE_U_COMPETENCY_MATRIX', 'ROLE_R_AUDIT'])
    const yes = await mountCard()
    const btn = yes.find('[data-testid^="version-transitions-"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('aria-label')).toBe('Переходы')
  })

  it('дата версии: колонка «Создана» + второй строкой «активирована ДД.ММ.ГГГГ», у не активированной строки нет (приёмка 16.12)', async () => {
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [{
      key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик', has_draft: true,
      versions: versions.map((v) => (v.status === 'active'
        ? { ...v, activated_at: '2026-12-01T10:00:00' } : v)),
    }] })
    const w = await mountCard()
    const activeRow = versionRow(w, 'активная')
    expect(activeRow.find('[data-testid="version-activated"]').text()).toBe('активирована 01.12.2026')
    // устаревшая версия с датой прошлой активации тоже её показывает — это факт истории
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [{
      key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик', has_draft: false,
      versions: versions.map((v) => (v.status === 'deprecated'
        ? { ...v, activated_at: '2026-10-02T09:30:00' } : v)),
    }] })
    const w2 = await mountCard()
    expect(versionRow(w2, 'устаревшая').find('[data-testid="version-activated"]').text())
      .toBe('активирована 02.10.2026')
    // версии без даты активации — только день создания
    expect(versionRow(w, 'архивная').find('[data-testid="version-activated"]').exists()).toBe(false)
  })

  it('неизвестный matrixId — явная ошибка, не пустая таблица', async () => {
    const w = await mountCard(999)
    expect(w.find('[data-testid="matrix-error"]').text()).toContain('не найдена')
    expect(w.find('[data-testid="matrix-versions"]').exists()).toBe(false)
  })

  it('«Активировать» — только у готовой версии (черновик проходит «Готова к активации»)', async () => {
    const w = await mountCard()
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
    const w = await mountCard()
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
    const w = await mountCard()
    const btn = versionRow(w, 'устаревшая').find('[data-testid="version-reactivate"]')
    expect(btn.attributes('disabled')).toBeDefined()
  })

  it('реестр: непокрытый тип — незакрытый пункт; после назначения окно остаётся открытым', async () => {
    ;(competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mockResolvedValueOnce(notReady)
    const w = await mountCard()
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
    const w = await mountCard()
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
    const w = await mountCard()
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
      const w = await mountCard()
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
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0 }] } }))
    try {
      const w = await mountCard()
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
      // последствия — из превью воздействия (запрос до нажатия): ничего не ждёт
      expect(competenciesApi.assessorImpact).toHaveBeenCalledWith(35, 5, 'soft')
      expect(question.message).toContain('Подтверждённых им сторон в открытых сессиях нет')
      expect(question.message).toContain('Останутся оценивать: Смирнов Сергей')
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
      { employee_id: 5, name: 'Смирнов Сергей', email: 's@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0 },
      { employee_id: 8, name: 'Ковалёв Тимур', email: 'k@itgri.ru',
        needs_replacement: false, no_right: true, removable: true, stuck_sessions: 0 }] } }))
    try {
      const w = await mountCard()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      ask.mockResolvedValueOnce(null as unknown as boolean)
      await dialog(w).findAll('button[aria-label="Убрать"]')[1]!.trigger('click')
      await settle()
      const [question] = ask.mock.calls[0] as unknown as [{ message: string }]
      expect(question.message).toContain('Кого: Ковалёв Тимур')
      expect(competenciesApi.assessorImpact).toHaveBeenCalledWith(35, 8, 'soft')
      expect(question.message).toContain('Подтверждённых им сторон в открытых сессиях нет')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('копирование: успех, «уже скопировано», «нечего копировать» — ноль не выдаётся за успех; окно остаётся открытым', async () => {
    const copy = competenciesApi.copyAssessors as ReturnType<typeof vi.fn>
    const w = await mountCard()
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
    const w = await mountCard()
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
    const w = await mountCard()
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
      const w = await mountCard()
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
      const w = await mountCard()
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
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    expect(dialog(w).find('[data-testid="readiness-line"]').text())
      .toContain('Чек-лист готовности к активации закрыт — версия готова.')
    expect(dialog(w).find('.failed-list').exists()).toBe(false)
  })

  // заказчик 14.12: «делай ссылку на фильтр, не выводи их в модалке» — открытые
  // сессии версии показаны одной ссылкой в реестр сессий
  it('открытые сессии версии — одной ссылкой в реестр с фильтром версии и статуса', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    readiness.mockResolvedValueOnce({ ...readyAll, open_sessions: [
      { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис',
        acting_employee_id: 5, acting_name: 'Логинов Пётр', at_risk: false },
      { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор',
        acting_employee_id: null, acting_name: null, at_risk: true },
    ] })
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const block = dialog(w).find('[data-testid="registry-open-sessions"]')
    const link = block.find('[data-testid="registry-open-sessions-link"]')
    expect(link.text()).toBe('Открытых сессий по версии: 2 →')
    expect(link.attributes('to')).toBe('/admin/assessment-sessions?matrix_id=35&status=open')
    // переход по ссылке закрывает окно: вкладки админки не перемонтируются, диалог
    // иначе остаётся поверх реестра, куда ведёт ссылка (найдено глазами на live)
    await link.trigger('click')
    await settle()
    expect(w.find('[data-testid="assessors-dialog"]').exists()).toBe(false)
  })

  it('открытых сессий нет — сказано, что правка коснётся только новых', async () => {
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const block = dialog(w).find('[data-testid="registry-open-sessions"]')
    expect(block.find('[data-testid="registry-open-sessions-none"]').text())
      .toContain('Открытых сессий по версии нет')
    expect(block.find('[data-testid="registry-open-sessions-link"]').exists()).toBe(false)
  })

  it('снять некому: модалка до нажатия называет ждущие сессии, «Назначить замену» открывает выбор', async () => {
    // change competency-assessor-reconfirmation (вместо строки-причины у кнопки):
    // последний способный, чью оценку ждут сессии, — кнопка на месте, а до снятия
    // модалка объясняет «некому» и ведёт назначать замену. Имена — без переходов:
    // с карточки ответственных не уводим (заказчик 16.12)
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
        removable: false, stuck_sessions: 2 }] } }))
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...emptyImpact(), employee_id: 5, types: { soft: { ...emptyImpact().types.soft,
        capable_left: [], no_one_left: true, stuck_sessions: [
          { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис' },
          { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор' }] } } })
    try {
      const w = await mountCard()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      const remove = dialog(w).find('button[aria-label="Убрать"]')
      expect(remove.exists()).toBe(true)
      expect(dialog(w).find('[data-testid="assessor-stuck"]').exists()).toBe(false)
      await remove.trigger('click')
      await settle()
      const [question] = ask.mock.calls[0] as unknown as [{
        header: string; message: string; okLabel: string
        details: { label: string; items: { label: string; to?: string }[]; allTo?: string }[] }]
      expect(question.header).toBe('Перекинуться некому')
      expect(question.okLabel).toBe('Назначить замену')
      expect(question.message).toContain('его оценку ждут 2 сессии. Снять можно после назначения замены.')
      expect(question.details![0]!.label).toBe('Ждут оценку (2):')
      expect(question.details![0]!.items).toEqual([
        { label: 'Бэкендов Борис — soft', to: undefined }, { label: 'Дзюба Виктор — soft', to: undefined }])
      expect(question.details![0]!.allTo).toBeUndefined()
      // снятия не было; выбор ответственного открыт — тем же типом, в этом же окне
      expect(competenciesApi.removeAssessor).not.toHaveBeenCalled()
      expect(dialog(w).exists()).toBe(true)
      expect(w.find('.p-multiselect-overlay').exists()).toBe(true)
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('снятие: модалка называет воздействие превью — стороны, задания, кто останется, ссылками; подтверждение шлёт снятие', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0 }] } }))
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...emptyImpact(), employee_id: 5, employee_name: 'Логинов Пётр', types: { soft: {
        ...emptyImpact().types.soft,
        confirmed_sides: [
          { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис', type_code: 'soft', status: 'submitted' },
          { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор', type_code: 'soft', status: 'submitted' }],
        open_assignments: [{ id: 44, status: 'pending', session_id: 4, employee_id: 9, employee_name: 'Егоров Егор' }] } } })
    try {
      const w = await mountCard()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      const remove = dialog(w).find('button[aria-label="Убрать"]')
      ask.mockResolvedValueOnce(null as unknown as boolean)
      await remove.trigger('click')
      await settle()
      expect(competenciesApi.removeAssessor).not.toHaveBeenCalled()  // отказ — без запроса
      const [question] = ask.mock.calls[0] as unknown as [{
        header: string; message: string; danger?: boolean
        details: { label: string; items: { label: string; to?: string }[]; allTo?: string }[] }]
      expect(question.header).toBe('Убрать из оценщиков')
      expect(question.danger).toBe(true)
      expect(question.message).toContain('Уйдут на повторное подтверждение: 2 стороны — оценки сохранены')
      expect(question.message).toContain('Закроются задания оценки: 1')
      expect(question.message).toContain('Останутся оценивать: Смирнов Сергей')
      // каждая запись — переходом в блок сессии карточки; полный список — «Сотрудники» по ids
      expect(question.details).toEqual([
        { label: 'Стороны на повторном подтверждении (2):', allTo: '/staff?ids=7,8',
          items: [{ label: 'Бэкендов Борис — soft', to: '/staff/7?session=2' },
            { label: 'Дзюба Виктор — soft', to: '/staff/8?session=3' }] },
        { label: 'Закроются задания (1):', allTo: '/staff?ids=9',
          items: [{ label: 'Егоров Егор — soft', to: '/staff/9?session=4' }] }])
      // подтверждение — тот же запрос снятия
      ask.mockResolvedValueOnce('' as unknown as boolean)
      await remove.trigger('click')
      await settle()
      expect(competenciesApi.removeAssessor).toHaveBeenCalledTimes(1)
      expect(competenciesApi.removeAssessor).toHaveBeenCalledWith(35, 'soft', 5)
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('снятие подтвердившего: строка результата называет и смену действующего, и повторное подтверждение', async () => {
    // поймано e2e: фраза о повторном подтверждении была только у ответа без смены
    // действующего — а снимают обычно именно его
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0 }] } }))
    ;(competenciesApi.removeAssessor as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      removed: true, assignments_created: 1, assignments_cancelled: 1, spares_added: 0,
      acting_changed: [{ session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис',
        type_code: 'soft', former_employee_id: 5, former_employee_name: 'Логинов Пётр',
        acting_employee_id: 6, acting_employee_name: 'Смирнов Сергей' }],
      reconfirmed_sides: [{ session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис',
        type_code: 'soft', status: 'draft' }] })
    try {
      const w = await mountCard()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      ask.mockResolvedValueOnce('' as unknown as boolean)
      await dialog(w).find('button[aria-label="Убрать"]').trigger('click')
      await settle()
      expect(competenciesApi.removeAssessor).toHaveBeenCalledWith(35, 'soft', 5)
      expect(notice(w).text()).toBe('Действующий сменился: сессия #2 (Бэкендов Борис), soft: '
        + 'Логинов Пётр → Смирнов Сергей. Задания пересозданы, уведомления отправлены. '
        + 'Подтверждённые им стороны ушли на повторное подтверждение: 1.')
      expect((w.vm as any).registryNotice.severity).toBe('warn')
    } finally { readiness.mockImplementation(baseImpl) }
  })

  it('назначение: без возвращаемых сторон запрос уходит сразу, без вопроса', async () => {
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    ;(w.vm as any).assessorsPick = [5]
    await settle()
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assessorImpact).toHaveBeenCalledWith(35, 5, 'soft')  // превью — до запроса
    expect(ask).not.toHaveBeenCalled()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(35, 'soft', [5])
    expect(competenciesApi.restoreConfirmations).not.toHaveBeenCalled()
  })

  it('назначение исключённого ранее: выбор «вернуть / оставить» — «вернуть» шлёт назначение и восстановление', async () => {
    const restorable = [{ session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис' }]
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...emptyImpact(), employee_id: 5, types: { soft: { ...emptyImpact().types.soft,
        in_registry: false, restorable,
        not_restorable: [{ session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор',
          reason: 'изменена преемником' }] } } })
    ;(competenciesApi.restoreConfirmations as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      restored: restorable, not_restored: [] })
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    ;(w.vm as any).assessorsPick = [5]
    await settle()
    ask.mockResolvedValueOnce(null as unknown as boolean)
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    // выбор показан до запроса назначения; отказ — ничего не шлётся
    expect(competenciesApi.assignAssessors).not.toHaveBeenCalled()
    const [question] = ask.mock.calls[0] as unknown as [{
      header: string; message: string; choices: { label: string; value: string }[]
      details: { label: string; items: { label: string; to?: string }[] }[] }]
    expect(question.header).toBe('Вернуть прежние подтверждения?')
    expect(question.message).toContain('Кого: Логинов Пётр')
    expect(question.message).toContain('1 сторона открытых сессий ждут повторного подтверждения')
    expect(question.choices.map((c) => c.value)).toEqual(['return', 'keep'])
    expect(question.choices[0]!.label).toBe('Вернуть как было (1)')
    expect(question.details[0]).toEqual({ label: 'Можно вернуть (1):', allTo: '/staff?ids=7',
      items: [{ label: 'Бэкендов Борис — soft', to: '/staff/7?session=2' }] })
    expect(question.details[1]!.items[0]).toEqual({ label: 'Дзюба Виктор — изменена преемником',
      to: '/staff/8?session=3' })
    // «вернуть как было»: назначение, затем восстановление — по каждому выбранному
    ask.mockResolvedValueOnce('return' as unknown as boolean)
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(35, 'soft', [5])
    expect(competenciesApi.restoreConfirmations).toHaveBeenCalledTimes(1)
    expect(competenciesApi.restoreConfirmations).toHaveBeenCalledWith(35, 'soft', 5)
    expect(notice(w).text()).toContain('Возвращено подтверждений: 1')
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockImplementation(async () => emptyImpact())
  })

  it('назначение исключённого ранее: «оставить преемнику» — только назначение, без восстановления', async () => {
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...emptyImpact(), employee_id: 5, types: { soft: { ...emptyImpact().types.soft,
        restorable: [{ session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис' }] } } })
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    ;(w.vm as any).assessorsPick = [5]
    await settle()
    ask.mockResolvedValueOnce('keep' as unknown as boolean)
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(35, 'soft', [5])
    expect(competenciesApi.restoreConfirmations).not.toHaveBeenCalled()
  })

  it('«Вернуть подтверждения · N» в строке — только когда есть что возвращать; модалка со ссылками шлёт восстановление', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const baseImpl = readiness.getMockImplementation() as unknown as () => Promise<unknown>
    readiness.mockImplementation(async () => ({ ...readyAll, assessors: { soft: [
      { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0, restorable: 2 },
      { employee_id: 6, name: 'Смирнов Сергей', email: 's@itgri.ru', needs_replacement: false,
        removable: true, stuck_sessions: 0, restorable: 0 },
      // без права восстановление недоступно (409) — действия в строке нет
      { employee_id: 7, name: 'Егоров Егор', email: 'e@itgri.ru', needs_replacement: false,
        no_right: true, removable: true, stuck_sessions: 0, restorable: 3 }] } }))
    ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...emptyImpact(), employee_id: 5, types: { soft: { ...emptyImpact().types.soft,
        restorable: [
          { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис' },
          { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор' }] } } })
    ;(competenciesApi.restoreConfirmations as ReturnType<typeof vi.fn>).mockClear()
    ;(competenciesApi.restoreConfirmations as ReturnType<typeof vi.fn>).mockResolvedValue({
      restored: [
        { session_id: 2, employee_id: 7, employee_name: 'Бэкендов Борис' },
        { session_id: 3, employee_id: 8, employee_name: 'Дзюба Виктор' }],
      not_restored: [] })
    try {
      const w = await mountCard()
      await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      const action = dialog(w).find('[data-testid="assessor-restore-5"]')
      // действие строки — значком (заказчик 20.12): число вернённых — в доступном имени и подсказке
      expect(action.text()).toBe('')
      expect(action.attributes('aria-label')).toBe('Вернуть подтверждения: 2')
      expect(action.find('.pi-undo').exists()).toBe(true)
      expect(dialog(w).find('[data-testid="assessor-restore-6"]').exists()).toBe(false)
      expect(dialog(w).find('[data-testid="assessor-restore-7"]').exists()).toBe(false)
      await action.trigger('click')
      await settle()
      const [question] = ask.mock.calls[0] as unknown as [{
        header: string; message: string; okLabel: string
        details: { label: string; items: { label: string; to?: string }[] }[] }]
      expect(question.header).toBe('Вернуть подтверждения')
      expect(question.okLabel).toBe('Вернуть')
      expect(question.message).toContain('Кого: Логинов Пётр')
      expect(question.message).toContain('Вернутся как было: 2 стороны — снова подтверждены им с прежней датой')
      expect(question.details[0]).toEqual({ label: 'Вернутся как было (2):', allTo: '/staff?ids=7,8',
        items: [{ label: 'Бэкендов Борис — soft', to: '/staff/7?session=2' },
          { label: 'Дзюба Виктор — soft', to: '/staff/8?session=3' }] })
      // подтверждение — запрос восстановления по строке
      await action.trigger('click')
      await settle()
      expect(competenciesApi.restoreConfirmations).toHaveBeenCalledWith(35, 'soft', 5)
      // результат — строкой в окне (поле ответа not_restored; регрессия e2e: строка
      // молчала — читалось поле превью, а мок был под него подогнан)
      expect(notice(w).text()).toBe('Возвращено подтверждений: 2')
    } finally {
      readiness.mockImplementation(baseImpl)
      ;(competenciesApi.assessorImpact as ReturnType<typeof vi.fn>).mockImplementation(async () => emptyImpact())
    }
  })

  it('список назначения — только способные (кандидаты готовности); кандидатов нет — где выдать право', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    const w = await mountCard()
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

  it('кандидатов нет, но способные уже в реестре — текст про это, а не «права роли нет ни у кого»',
    async () => {
      // сцена потери роли: единственный способный уже назначен, второй в реестре без права
      const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
      const w = await mountCard()
      readiness.mockResolvedValueOnce({ ...readyAll, candidates: {}, assessors: { soft: [
        { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', needs_replacement: false,
          no_right: false, removable: false, stuck_sessions: 2 },
        { employee_id: 6, name: 'Ковалёв Тимур', email: 'k@itgri.ru', needs_replacement: false,
          no_right: true, removable: true, stuck_sessions: 0 }] } })
      ;(w.vm as any).assessorsVisible = false
      await settle()
      await versionRow(w, 'готова').find('[data-testid="version-assessors"]').trigger('click')
      await settle()
      expect((w.vm as any).candidateOptions).toEqual([])
      expect(w.find('[data-testid="assessors-no-candidates"]').text())
        .toContain('Все сотрудники с правом роли по типу «soft» уже в реестре')
    })

  it('пока реестр грузится — загрузка, не «Нет данных»; ошибка запроса — явное состояние', async () => {
    const readiness = competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>
    let fail!: (e: unknown) => void
    readiness.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }) as never)
    const w = await mountCard()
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
    const w = await mountCard()
    await versionRow(w, 'черновик').find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    await w.findAll('button').find((b) => b.text().includes('Скопировать с предыдущей'))!.trigger('click')
    await settle()
    expect(notice(w).text()).toBe('Скопировано ответственных: 1. Пропущено без права оценки: 1')
    expect((w.vm as any).registryNotice.severity).toBe('warn')
  })

  // Ссылки на реестр ответственных версии (?registry=<id>): сюда ведут причины
  // запуска «нет ответственного» (change assessment-launch-linkage)
  it('deep link ?registry= открывает диалог той версии и расходуется', async () => {
    routeMock.query = { registry: '33' }
    const w = await mountCard()
    expect(dialog(w).exists()).toBe(true)
    expect(dialog(w).text()).toContain('Backend-разработчик · v3')
    expect(competenciesApi.schemaReadiness).toHaveBeenLastCalledWith(33)
    // параметр потрачен — адрес остаётся честным
    expect(routerReplace).toHaveBeenCalledWith({ query: { registry: undefined } })

    // расходование: смены адреса без registry новых открытий не дают
    const callsAfterOpen = (competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mock.calls.length
    routeMock.query = {}
    await settle()
    expect((competenciesApi.schemaReadiness as ReturnType<typeof vi.fn>).mock.calls.length)
      .toBe(callsAfterOpen)
    expect(dialog(w).exists()).toBe(true) // открытое окно само не закрывается
  })

  it('пункты версии — действием «Пункты» (строка кнопкой не является)', async () => {
    const w = await mountCard()
    const draftRow = versionRow(w, 'черновик')
    // клик по строке ничего не открывает (tables-unified-format 5.3)
    await draftRow.trigger('click')
    await settle()
    expect(w.find('[data-testid="version-panel"]').exists()).toBe(false)
    await draftRow.find('[data-testid="version-items"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="version-panel"]').exists()).toBe(true)
  })

  it('«Скачать текущую схему» — у активной версии, запрос с её id', async () => {
    const w = await mountCard()
    expect(versionRow(w, 'активная').find('[data-testid="version-export"]').exists()).toBe(true)
    expect(versionRow(w, 'черновик').find('[data-testid="version-export"]').exists()).toBe(false)
    await versionRow(w, 'активная').find('[data-testid="version-export"]').trigger('click')
    await settle()
    expect(competenciesApi.schemaExport).toHaveBeenCalledWith(33)
  })
})

// Путь настройки системы (change competency-setup-path): типы → схемы →
// ответственные → запуск; незакрытый шаг ведёт прямо к месту работы.
// Шаг 1 ведёт в отдельный раздел типов, «К строкам» шага 3 — фильтр реестра
describe('CompetencySchemasTab: путь настройки (competency-setup-path)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  const step = (w: Wrapper, testid: string) => w.find(`[data-testid="${testid}"]`)
  /** ссылки-стабом: путь в href, query — JSON-атрибутом (to бывает объектом) */
  const mountTab = async () => {
    const w = mount(CompetencySchemasTab, {
      global: { stubs: { teleport: true, RadarChart: true, RouterLink: {
        template: '<a :href="to && to.path ? to.path : to" :data-query="JSON.stringify((to && to.query) || {})"><slot /></a>',
        props: ['to'] } } } })
    await settle()
    return w
  }

  it('шаги с состояниями из данных страницы; незакрытые — числом и действием', async () => {
    ;(competenciesApi.schemasCoverage as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type_code: 'hard', specialty: 'qa', status: 'missing', active_version: null,
        versions_count: 0, items_count: 0, updated_at: null, excluded: false },
    ] as never)
    ;(competencyTypesApi.all as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { code: 'hard', title: 'Харды', order_no: 10, is_active: true }])
    const w = await mountTab()
    // шаг 1: типы из реестра — есть, шаг закрыт; управление типами — отдельный раздел
    expect(step(w, 'setup-step-types').classes()).toContain('done')
    expect(step(w, 'setup-types-count').text()).toBe('типов: 1')
    expect(step(w, 'setup-types-edit').attributes('href')).toBe('/admin/types')
    // шаг 2: одна роль без схемы — незакрыт
    expect(step(w, 'setup-step-schemas').classes()).not.toContain('done')
    expect(step(w, 'setup-schemas-count').text()).toBe('ролей без схемы: 1')
    const covLink = step(w, 'setup-step-schemas').find('a')
    expect(covLink.attributes('href')).toBe('/admin/schemas-coverage')
    expect(covLink.attributes('data-query')).toBe('{"missing":"1"}')
    // шаг 3: активная версия без способного ответственного (моки версий без assessors)
    expect(step(w, 'setup-step-assessors').classes()).not.toContain('done')
    expect(step(w, 'setup-assessors-count').text()).toBe('версий без ответственных: 1')
    expect(step(w, 'setup-assessors-rows').exists()).toBe(true)
    // шаг 4: два незакрытых шага
    expect(step(w, 'setup-ready-state').text()).toBe('не закрыто шагов: 2')
    expect(step(w, 'setup-step-ready').classes()).not.toContain('done')
    expect(step(w, 'setup-to-launches').attributes('href')).toBe('/admin/reassessment')
  })

  it('пока данные грузятся — шагов нет: нули и «можно запускать» до загрузки не показываются', async () => {
    let release!: (v: unknown) => void
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(new Promise((r) => { release = r }) as never)
    const w = await mountTab()
    expect(step(w, 'setup-path').exists()).toBe(false)
    expect(step(w, 'setup-loading').text()).toContain('загружается')
    release({ groups: [] })
    await settle()
    expect(step(w, 'setup-path').exists()).toBe(true)
    expect(step(w, 'setup-loading').exists()).toBe(false)
  })

  it('всё закрыто — шаги зелёные, «можно запускать»; действий у закрытых шагов нет', async () => {
    // активной версии нет — некому «не хватать» ответственных
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: false, versions: versions.filter((v) => v.status !== 'active') },
    ] })
    ;(competencyTypesApi.all as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { code: 'soft', title: 'Софты', order_no: 20, is_active: true }])
    const w = await mountTab()
    for (const id of ['setup-step-types', 'setup-step-schemas', 'setup-step-assessors',
                      'setup-step-ready']) {
      expect(step(w, id).classes()).toContain('done')
    }
    expect(step(w, 'setup-ready-state').text()).toBe('можно запускать')
    // закрывать нечего — «К строкам» и «Покрытие схем» не показываются
    expect(step(w, 'setup-assessors-rows').exists()).toBe(false)
    expect(step(w, 'setup-schemas-coverage').exists()).toBe(false)
  })

  it('покрытие не загрузилось — шаг 2 с явной ошибкой, не «ноль ролей без схемы»', async () => {
    ;(competenciesApi.schemasCoverage as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('boom'))
    const w = await mountTab()
    expect(step(w, 'setup-schemas-failed').text()).toContain('покрытие не загрузилось')
    expect(step(w, 'setup-schemas-count').exists()).toBe(false)
    expect(step(w, 'setup-step-schemas').classes()).not.toContain('done')
  })

  it('шаг 3 «К строкам» — плашка реестра «без способного ответственного»: одна матрица из двух, снятие возвращает', async () => {
    // реестр: строка = матрица; вторая — со способным ответственным, остаётся за фильтром
    const capable = [
      { ...versions[2]!, assessors: [{ employee_id: 5, full_name: 'Логинов Пётр', capable: true }] },
    ]
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions },
      { key: 'soft|frontend', type_code: 'soft', specialty: 'Frontend-разработчик',
        has_draft: false, versions: capable },
    ] })
    const w = await mountTab()
    const matrixRows = () => w.findAll('[data-testid="schemas-table"] tbody tr')
      .filter((r) => r.find('[data-testid="matrix-responsible"]').exists())
    expect(matrixRows()).toHaveLength(2)
    // плашка не нажата: число — сколько строк отвечает фильтру
    const chip = w.find('[data-testid="fchip-no-capable"]')
    expect(chip.attributes('aria-pressed')).toBe('false')
    expect(chip.text()).toContain('без способного ответственного · 1')
    await step(w, 'setup-assessors-rows').trigger('click')
    await settle()
    expect(chip.attributes('aria-pressed')).toBe('true')
    expect(matrixRows()).toHaveLength(1)
    expect(matrixRows()[0]!.text()).toContain('Backend-разработчик')
    // снятие — повторным кликом по плашке
    await chip.trigger('click')
    await settle()
    expect(matrixRows()).toHaveLength(2)
  })

  // Реестр матриц (заказчик 16.12): строка = матрица с базовой информацией,
  // разбор — в карточке по действию «Открыть»
  it('строка реестра: активная версия, действующий, черновик; «Открыть» — на маршрут карточки', async () => {
    const withAssessors = { ...versions[2]!, assessors: [
      { employee_id: 5, full_name: 'Логинов Пётр', capable: false },
      { employee_id: 6, full_name: 'Смирнов Сергей', capable: true },
    ] }
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions: [withAssessors, ...versions.filter((v) => v.id !== 33)] },
    ] })
    const w = await mountTab()
    const row = w.findAll('[data-testid="schemas-table"] tbody tr')
      .filter((r) => r.find('[data-testid="matrix-responsible"]').exists())[0]!
    // активная версия — базовая информация: номер, пунктов, создана
    expect(row.find('[data-testid="matrix-active"]').text()).toContain('v3 · пунктов 4')
    expect(row.text()).toContain('создана')
    // действующий — первый СПОСОБНЫЙ (Смирнов), остальные числом; у первого права нет,
    // но способный есть — «под угрозы» нет
    expect(row.find('[data-testid="matrix-responsible"]').text()).toContain('Смирнов Сергей')
    expect(row.text()).toContain('ещё 1')
    expect(row.find('[data-testid="matrix-at-risk"]').exists()).toBe(false)
    // черновик — номером версии
    expect(row.find('[data-testid="draft-badge"]').text()).toBe('черновик v5')
    // «Открыть» — на карточку (id активной версии)
    const open = row.find('button[aria-label="Открыть"]')
    expect(open.exists()).toBe(true)
    await open.trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/admin/schemas/33')
  })

  it('без активной версии: «нет активной», действующего нет; «под угрозой» — назначенные без права', async () => {
    const noActive = versions.filter((v) => v.status !== 'active')
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|qa', type_code: 'soft', specialty: 'QA-инженер',
        has_draft: false, versions: noActive },
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: false, versions: [
          { ...versions[2]!, assessors: [{ employee_id: 5, full_name: 'Логинов Пётр', capable: false }] }] },
    ] })
    const w = await mountTab()
    const rows = w.findAll('[data-testid="schemas-table"] tbody tr')
      .filter((r) => r.find('[data-testid="matrix-responsible"]').exists())
    expect(rows).toHaveLength(2)
    const qa = rows.find((r) => r.text().includes('QA-инженер'))!
    expect(qa.find('[data-testid="matrix-active"]').text()).toContain('нет активной')
    // у пары без активной версии ответственных не показывают
    expect(qa.find('[data-testid="matrix-responsible"]').text()).toContain('—')
    // у активной только неспособные — «под угрозой», первый по порядку назначения
    const backend = rows.find((r) => r.text().includes('Backend-разработчик'))!
    expect(backend.find('[data-testid="matrix-responsible"]').text()).toContain('Логинов Пётр')
    expect(backend.find('[data-testid="matrix-at-risk"]').exists()).toBe(true)
    // «Открыть» у пары с активной — id активной версии
    await backend.find('button[aria-label="Открыть"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/admin/schemas/33')
    // «Открыть» без активной — id старшей версии (карточка пары всё равно нужна)
    await qa.find('button[aria-label="Открыть"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/admin/schemas/35')
  })

  // заказчик 23.12: «Не увидел, где есть кнопка скачать текущую схему, не смог воспроизвести
  // это действие» — значок был только в карточке матрицы, в строке версии
  it('«Скачать текущую схему» — значком строки реестра: клик — запрос с id активной версии и файл её имени; без активной — значка нет', async () => {
    const noActive = versions.filter((v) => v.status !== 'active')
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|qa', type_code: 'soft', specialty: 'QA-инженер', has_draft: false, versions: noActive },
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик', has_draft: false, versions },
    ] })
    ;(competenciesApi.schemaExport as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Blob(['schema-xlsx']))
    // jsdom не умеет object URL: ссылка и «клик» по якорю — заглушками, имя файла — из якоря
    URL.createObjectURL = vi.fn(() => 'blob:schema')
    URL.revokeObjectURL = vi.fn()
    let saved = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved = this.download
    })
    const w = await mountTab()
    const rows = w.findAll('[data-testid="schemas-table"] tbody tr')
      .filter((r) => r.find('[data-testid="matrix-responsible"]').exists())
    const backend = rows.find((r) => r.text().includes('Backend-разработчик'))!
    const download = backend.find('[data-testid="matrix-export-soft-Backend-разработчик"]')
    expect(download.exists(), 'значок выгрузки — в строке с активной версией').toBe(true)
    expect(download.attributes('aria-label')).toBe('Скачать текущую схему')
    const qa = rows.find((r) => r.text().includes('QA-инженер'))!
    expect(qa.find('[data-testid^="matrix-export-"]').exists(), 'без активной версии выгружать нечего').toBe(false)
    await download.trigger('click')
    await settle()
    expect(competenciesApi.schemaExport).toHaveBeenCalledTimes(1)
    expect(competenciesApi.schemaExport).toHaveBeenCalledWith(33)
    expect(saved, 'имя файла — то же, что у значка в карточке матрицы')
      .toBe('schema-soft-Backend-разработчик-v3.xlsx')
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:schema')
  })
})

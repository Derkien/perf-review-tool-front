import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'

const { routerPush, routerReplace, confirmAsk } = await vi.hoisted(() => ({
  routerPush: vi.fn(async () => undefined),
  routerReplace: vi.fn(async () => undefined),
  confirmAsk: vi.fn(async () => 'ok'),
}))

// маршрут мутабельный: тесты шагов меняют params.step/query (как это сделал бы роутер)
const routeMock = { params: { id: '7', step: 'composition' }, query: {} as Record<string, unknown>,
                    path: '/calibration/drafts/7/composition' }

const draftBase = {
  id: 7, cycle_id: 3, title: 'Черновик #7', author_user_id: 1,
  confirmed_step: 'composition', launched_at: null,
  buckets: [
    { key: 'backend', title: 'Backend', zone: 'backend', employee_ids: [6, 7],
      participants: [
        { user_id: 2, source: 'proposed', employee_id: 12 },
        { user_id: 3, source: 'added', employee_id: null },
      ],
      participant_ids: [2, 3], participant_sources: { '2': 'proposed', '3': 'added' },
      host_user_id: null, scheduled_at: null, assessed_type_ids: [1, 2] },
    { key: 'frontend', title: 'Frontend', zone: 'frontend', employee_ids: [8],
      participants: [{ user_id: 4, source: 'proposed' }],
      participant_ids: [4], participant_sources: { '4': 'proposed' },
      host_user_id: 4, scheduled_at: null, assessed_type_ids: [1, 2] },
  ],
  excluded: [],
  sessions: [],
  check: { blockers: [], warnings: [] },
}

const staff = [
  { id: 6, full_name: 'Бэкендов Бэк', grade: 'C1', functional_group: 'backend' },
  { id: 7, full_name: 'Бэкендов Второй', grade: 'B2', functional_group: 'backend' },
  { id: 8, full_name: 'Фронтов Фрон', grade: 'A1', functional_group: 'frontend' },
]
const users = [
  { id: 2, full_name: 'Рукль Рук' },
  { id: 3, full_name: 'Лидеров Лид' },
  { id: 4, full_name: 'Фронтовый Рукль' },
  { id: 5, full_name: 'Лидеров Второй' },
]

vi.mock('../src/api/endpoints', () => ({
  calibrationApi: {
    draft: vi.fn(async () => JSON.parse(JSON.stringify(draftBase))),
    patchDraft: vi.fn(async (_id: number, body: { buckets?: unknown[]; excluded?: unknown[] }) => ({
      ...JSON.parse(JSON.stringify(draftBase)),
      buckets: body.buckets || draftBase.buckets,
      excluded: body.excluded || [],
    })),
    recomputeDraft: vi.fn(async () => ({
      ...JSON.parse(JSON.stringify(draftBase)),
      buckets: [{ ...draftBase.buckets[0], employee_ids: [6, 7, 8] }, draftBase.buckets[1]],
    })),
    launchDraft: vi.fn(async () => ({
      sessions: [{ id: 11, title: 'Backend', status: 'scheduled' },
                 { id: 12, title: 'Frontend', status: 'scheduled' }],
    })),
    // состав черновика — страницами с сервера (долг 2): строки «сотрудник × бакет»
    draftEmployees: vi.fn(async () => ({
      items: [
        { employee_id: 6, name: 'Бэкендов Бэк', grade: 'C1', zone: 'backend',
          bucket_key: 'backend', bucket_title: 'Backend' },
        { employee_id: 7, name: 'Бэкендов Второй', grade: 'B2', zone: 'backend',
          bucket_key: 'backend', bucket_title: 'Backend' },
        { employee_id: 8, name: 'Фронтов Фрон', grade: 'A1', zone: 'frontend',
          bucket_key: 'frontend', bucket_title: 'Frontend' },
      ],
      total: 3,
      facets: { backend: 2, frontend: 1 },
    })),
    participantsCatalog: vi.fn(async () => users),
  },
  staffApi: { listEmployees: vi.fn(async () => staff) },
  adminApi: { users: vi.fn(async () => [{ id: 9, email: 'x@example.com', full_name: 'X' }]) },
  competencyTypesApi: { all: vi.fn(async () => [
    { id: 1, code: 'hard', title: 'Харды', order_no: 1, is_active: true },
    { id: 2, code: 'soft', title: 'Софты', order_no: 2, is_active: true },
  ]) },
  trackAction: vi.fn(),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace,
                      resolve: (to: string) => ({ href: to }) }),
  useRoute: () => routeMock,
  onBeforeRouteLeave: vi.fn(),
  RouterLink: { props: ['to'], template: '<a :data-to="String(to)"><slot /></a>' },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CalibrationDraftWizard from '../src/components/CalibrationDraftWizard.vue'
import { adminApi, calibrationApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

/** автосохранение — дебаунс 600 мс: ждём его честно */
async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }
async function flushSave() { await settle(700) }

function mountWizard() {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: ['ROLE_C_CALIBRATION'], has_subordinates: false,
  } as any
  return mount(CalibrationDraftWizard, { global: { stubs: { teleport: true } } })
}

async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  const sel = w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  sel.vm.$emit('update:modelValue', value)
  sel.vm.$emit('change', { value })
  await settle()
}

describe('CalibrationDraftWizard: шаг «Состав»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '7', step: 'composition' }
    routeMock.query = {}
  })

  it('таблица сотрудников — страницами с сервера (долг 2); плашки — фасеты (Т5/Т9)', async () => {
    const w = mountWizard()
    await flushSave()
    expect(calibrationApi.draftEmployees).toHaveBeenCalledWith(7,
      expect.objectContaining({ page: 1, page_size: 50 }))
    const rows = w.findAll('[data-testid="draft-employees"] tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[0].text()).toContain('Бэкендов Бэк')
    const chips = w.findAll('[data-testid^="draft-bucket-chip-"]').map((c) => c.text())
    expect(chips).toEqual(['Backend · 2', 'Frontend · 1'])
  })

  it('перенос сотрудника в другой бакет — автосохранение PATCH с бакетами (Ф4)', async () => {
    const w = mountWizard()
    await flushSave()
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await pick(w, 'draft-emp-bucket-6', 'frontend')
    expect(w.find('[data-testid="draft-save-state"]').text()).toContain('Сохранение')
    await flushSave()
    expect(calibrationApi.patchDraft).toHaveBeenCalledWith(7, expect.objectContaining({
      confirmed_step: 'composition',
      buckets: expect.arrayContaining([
        expect.objectContaining({ key: 'frontend', employee_ids: expect.arrayContaining([6]) }),
      ]),
    }))
    expect(w.find('[data-testid="draft-save-state"]').text()).toContain('Сохранено')
  })

  it('исключить сотрудника: уходит из бакета в «Исключены», PATCH несёт excluded (Ф1/Ф4)', async () => {
    const w = mountWizard()
    await flushSave()
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="draft-emp-exclude-7"]').trigger('click')
    await flushSave()
    expect(w.find('[data-testid="draft-excluded"]').text()).toContain('Бэкендов Второй')
    expect(calibrationApi.patchDraft).toHaveBeenCalledWith(7, expect.objectContaining({
      excluded: [{ employee_id: 7, reason: 'исключён администратором' }],
    }))
  })

  it('«Пересобрать» — с подтверждением, серверное предложение заменяет правки', async () => {
    const w = mountWizard()
    await flushSave()
    await w.find('[data-testid="draft-recompute"]').trigger('click')
    await settle(50)
    expect(confirmAsk).toHaveBeenCalled()
    expect(calibrationApi.recomputeDraft).toHaveBeenCalledWith(7)
    // серверное предложение: 6, 7, 8 в одном бакете backend
    expect(JSON.stringify((w.vm as any).buckets)).toContain('[6,7,8]')
  })

  it('разделение массовым «Перенести в новый бакет» — один PATCH (Т7)', async () => {
    const w = mountWizard()
    await flushSave()
    // галочки по ключам строк (составные: бакет:сотрудник); testid на Checkbox,
    // ввод — во вложенном input
    await w.find('[data-testid="draft-employees-check-backend:6"] input').setValue(true)
    await w.find('[data-testid="draft-employees-check-backend:7"] input').setValue(true)
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="draft-split"]').trigger('click')
    await flushSave()
    const buckets = (w.vm as any).buckets as { key: string; employee_ids: number[] }[]
    console.log('DBG buckets:', JSON.stringify(buckets.map((b) => [b.key, b.employee_ids])))
    expect(buckets.find((b) => b.key === 'bucket-3')?.employee_ids.sort()).toEqual([6, 7])
    expect(buckets.find((b) => b.key === 'backend')?.employee_ids).toEqual([])
    expect(calibrationApi.patchDraft).toHaveBeenCalled()
  })

  it('добавление бакета — подтверждением', async () => {
    const w = mountWizard()
    await flushSave()
    await w.find('[data-testid="draft-add-bucket"]').trigger('click')
    await settle(50)
    const buckets = (w.vm as any).buckets as { key: string; title: string;
                                               employee_ids: number[] }[]
    expect(buckets.at(-1)?.title).toBe('ok')
    expect(buckets.at(-1)?.employee_ids).toEqual([])
  })

  it('вкладка «Участники» — своя таблица; добавление — с правом пользователей (Т1/Ф2)', async () => {
    routeMock.query = { tab: 'participants' }
    const w = mountWizard()
    await flushSave()
    // backend: участники 2 и 3; frontend: 4
    const rows = w.findAll('[data-testid="draft-participants"] tbody tr')
    expect(rows).toHaveLength(3)
    expect(w.find('[data-testid="draft-add-participants"]').exists()).toBe(true)
  })

  it('Ф2/B: участники и ведущие — из participants-catalog; adminApi.users не зовётся', async () => {
    routeMock.query = { tab: 'participants' }
    const w = mountWizard()
    await flushSave()
    // окно добавления открыто кандидатами каталога под пользователем только
    // с ROLE_C_CALIBRATION (cto-подобным) — без ROLE_R_USERS
    await w.find('[data-testid="draft-add-participants"]').trigger('click')
    await settle(50)
    const dialog = w.find('[data-testid="draft-add-participants-dialog"]')
    const candidates = dialog.findAll('[data-testid^="draft-add-part-user-"]')
    expect(candidates.length).toBeGreaterThan(0)
    expect(dialog.text()).toContain('Лидеров Второй')
    // старый источник (ROLE_R_USERS) не дёргается вовсе
    expect((adminApi.users as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0)
    await dialog.find('[data-testid="draft-add-part-done"]').trigger('click')
    // каталог загружен мастером: ведущий на «Параметрах» и кандидаты из него же
    expect(calibrationApi.participantsCatalog).toHaveBeenCalled()
    expect((w.vm as any).users).toHaveLength(4)
  })

  it('К.5: участник с employee_id — ссылка на карточку сотрудника, без — текст', async () => {
    routeMock.query = { tab: 'participants' }
    const w = mountWizard()
    await flushSave()
    const link = w.find('[data-testid="draft-part-staff-2"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('/staff/12')
    expect(link.attributes('target')).toBe('_blank')
    // без employee_id — имя текстом, ссылки нет
    expect(w.find('[data-testid="draft-part-staff-3"]').exists()).toBe(false)
    expect(w.findAll('[data-testid="draft-participants"] tbody tr')[1].text()).toContain('Лидеров Лид')
  })

  it('«Источник» участника — колонка с сортировкой; добавленный помечен «добавлен» (B3)', async () => {
    routeMock.query = { tab: 'participants' }
    const w = mountWizard()
    await flushSave()
    // Tier 2 добавлен администратором Tier 1/3/4 предложены системой
    expect(w.find('[data-testid="draft-part-source-2-backend"]').text()).toBe('предложен')
    expect(w.find('[data-testid="draft-part-source-3-backend"]').text()).toBe('добавлен')
    const sortable = w.findAll('[data-testid="draft-participants"] th[data-p-sortable-column="true"]')
      .map((c) => c.text().trim())
    expect(sortable).toContain('Источник')
    // добавление: участник появляется с источником «added», PATCH несёт participants
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="draft-add-participants"]').trigger('click')
    await settle(50)
    const dialog = w.find('[data-testid="draft-add-participants-dialog"]')
    await dialog.find('[data-testid="draft-add-part-bucket"]').findComponent(Select)
      .vm.$emit('update:modelValue', 'backend')
    await dialog.find('[data-testid="draft-add-part-q"]').setValue('Второй')
    await dialog.find('[data-testid="draft-add-part-user-5"]').trigger('click')
    await settle(30)
    expect(w.find('[data-testid="draft-part-source-5-backend"]').text()).toBe('добавлен')
    await flushSave()
    const call = (calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mock.calls.at(-1)
    const backend = (call?.[1] as { buckets: { key: string; participants:
      { user_id: number; source: string }[] }[] }).buckets.find((b) => b.key === 'backend')
    expect(backend?.participants).toContainEqual({ user_id: 5, source: 'added' })
  })

  it('фильтры вкладки «Участники» фильтруют таблицу: источник, поиск, бакет (Т2)', async () => {
    // регресс: фильтры в блоке были, а таблица получала неотфильтрованные строки
    routeMock.query = { tab: 'participants' }
    const w = mountWizard()
    await flushSave()
    const rows = () => w.findAll('[data-testid="draft-participants"] tbody tr')
    expect(rows()).toHaveLength(3)  // backend: 2 и 3; frontend: 4
    // источник — выбором: «добавлен» оставляет только добавленного администратором
    await pick(w, 'draft-part-source', 'added')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].text()).toContain('Лидеров Лид')
    await pick(w, 'draft-part-source', null)
    expect(rows()).toHaveLength(3)
    // поиск по имени
    await w.find('[data-testid="draft-part-q"]').setValue('Лидеров Лид')
    expect(rows()).toHaveLength(1)
    await w.find('[data-testid="draft-part-q"]').setValue('')
    // бакет
    await pick(w, 'draft-part-bucket', 'frontend')
    expect(rows()).toHaveLength(1)
    expect(w.find('[data-testid="draft-part-source-4-frontend"]').exists()).toBe(true)
  })
})

describe('CalibrationDraftWizard: К.1 — подтверждённый этап', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '7', step: 'composition' }
    routeMock.query = {}
  })

  it('адрес вперёд подтверждённого: мастер открывает подтверждённый этап', async () => {
    routeMock.params = { id: '7', step: 'composition' }
    const card = { ...JSON.parse(JSON.stringify(draftBase)), confirmed_step: 'check' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValueOnce(card)
    mountWizard()
    await flushSave()
    expect(routerReplace).toHaveBeenCalledWith('/calibration/drafts/7/check')
  })

  it('«К параметрам» подтверждает этап: PATCH с confirmed_step и переход адресом', async () => {
    const w = mountWizard()
    await flushSave()
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="draft-next-params"]').trigger('click')
    await settle(50)
    expect(calibrationApi.patchDraft).toHaveBeenCalledWith(7,
      expect.objectContaining({ confirmed_step: 'params' }))
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/7/params')
  })

  it('возврат по тропе — явное действие: PATCH несёт предыдущий этап', async () => {
    routeMock.params = { id: '7', step: 'params' }
    const card = { ...JSON.parse(JSON.stringify(draftBase)), confirmed_step: 'params' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(card)
    const w = mountWizard()
    await flushSave()
    // пройденный «Состав» — кнопка в тропе
    const back = w.find('[data-testid="draft-step-composition"] button')
    expect(back.exists()).toBe(true)
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await back.trigger('click')
    await settle(50)
    expect(calibrationApi.patchDraft).toHaveBeenCalledWith(7,
      expect.objectContaining({ confirmed_step: 'composition' }))
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/7/composition')
  })
})

describe('CalibrationDraftWizard: шаг «Параметры» (К.4)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('дефолтные даты выставлены бакетам без даты; пустая дата не пускает на проверку', async () => {
    routeMock.params = { id: '7', step: 'params' }
    const card = { ...JSON.parse(JSON.stringify(draftBase)), confirmed_step: 'params' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(card)
    const w = mountWizard()
    await flushSave()
    // дефолт применён на входе: завтра в 10:00 — локальное время со сдвигом пояса
    // (джоба сервера сравнивает с UTC: наивное «10:00» открыло бы сессию на пояс позже)
    for (const b of (w.vm as any).buckets as { scheduled_at: string }[]) {
      expect(b.scheduled_at).toMatch(/T10:00:00[+-]\d{2}:\d{2}$/)
    }
    // снять дату — «К проверке» не уходит (валидация на клиенте, подсветка на месте)
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    ;((w.vm as any).buckets as { scheduled_at: string | null }[])[0].scheduled_at = null
    await settle(30)
    await w.find('[data-testid="draft-next-check"]').trigger('click')
    await settle(50)
    expect(routerPush).not.toHaveBeenCalled()
    expect(calibrationApi.patchDraft).not.toHaveBeenCalled()
  })

  it('дата-время вводится с клавиатуры: «yyyy-mm-dd ЧЧ:ММ» применяется к бакету', async () => {
    // PrimeVue 4.5.5 сам текст в 24-часовом поле не применяет (ошибка библиотеки) —
    // разбор делает onDateType; неполный или несуществующий текст модель не трогает
    routeMock.params = { id: '7', step: 'params' }
    const card = { ...JSON.parse(JSON.stringify(draftBase)), confirmed_step: 'params' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(card)
    const w = mountWizard()
    await flushSave()
    const bucket = ((w.vm as any).buckets as { key: string; scheduled_at: string | null }[])[0]
    const input = w.find(`[data-testid="draft-params-date-${bucket.key}"] input`)
    await input.setValue('2026-12-21 04:17')
    await settle(30)
    const typed = /^2026-12-21T04:17:00[+-]\d{2}:\d{2}$/
    expect(bucket.scheduled_at).toMatch(typed)
    await input.setValue('2026-12-21 04:')
    await settle(30)
    expect(bucket.scheduled_at).toMatch(typed)
    await input.setValue('2026-02-31 04:17')
    await settle(30)
    expect(bucket.scheduled_at).toMatch(typed)
    // автосохранение несёт введённую дату
    await flushSave()
    const call = (calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mock.calls.at(-1)
    expect((call?.[1] as { buckets: { scheduled_at: string | null }[] }).buckets[0].scheduled_at)
      .toMatch(typed)
  })
})

describe('CalibrationDraftWizard: шаг «Проверка» (К.3)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  const cardWithProblems = () => ({
    ...JSON.parse(JSON.stringify(draftBase)),
    confirmed_step: 'check',
    check: {
      blockers: [
        { code: 'duplicate_bucket_employees', text: 'сотрудник в двух бакетах: 1', count: 1,
          employee_ids: [6] },
        { code: 'bucket_no_host', text: 'нет ведущего у бакета «Backend»', count: 1,
          bucket_keys: ['backend'] },
      ],
      warnings: [
        { code: 'manager_not_participant', text: 'line-руководитель не среди участников: 1',
          count: 1, employee_ids: [8] },
      ],
    },
  })

  it('находки с быстрыми действиями: «Убрать» → PATCH excluded, «Показать» → состав с фильтром', async () => {
    routeMock.params = { id: '7', step: 'check' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(cardWithProblems())
    const w = mountWizard()
    await flushSave()
    // блокер с сотрудниками: убрать прямо в строке находки
    ;(calibrationApi.patchDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="draft-check-exclude-duplicate_bucket_employees"]').trigger('click')
    await flushSave()
    expect(calibrationApi.patchDraft).toHaveBeenCalledWith(7, expect.objectContaining({
      excluded: [{ employee_id: 6, reason: 'исключён с шага «Проверка»' }],
    }))
    // «Показать» — список сотрудников фильтром на «Составе» (Т5)
    await w.find('[data-testid="draft-check-show-manager_not_participant"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith({
      path: '/calibration/drafts/7/composition',
      query: { emp_ids: '8' },
    })
    // бакетный блокер — «К параметрам»
    await w.find('[data-testid="draft-check-params-bucket_no_host"]').trigger('click')
    await settle(50)
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/7/params')
  })

  it('«Запустить» закрыт при блокирующих, открыт без них: подтверждение → launch', async () => {
    routeMock.params = { id: '7', step: 'check' }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(cardWithProblems())
    const w = mountWizard()
    await flushSave()
    const btn = w.find('[data-testid="draft-launch-btn"]')
    expect(btn.attributes('disabled')).toBeDefined()
    // снимаем блокеры: ведущий и дата у бакета, дублей нет
    ;(w.vm as any).draft = {
      ...(w.vm as any).draft,
      buckets: (w.vm as any).buckets.map((b: { host_user_id: number | null }) =>
        ({ ...b, host_user_id: b.host_user_id ?? 2, scheduled_at: '2026-12-25T10:00' })),
      check: { blockers: [], warnings: [] },
    }
    await settle(30)
    await w.find('[data-testid="draft-launch-btn"]').trigger('click')
    await settle(50)
    expect(confirmAsk).toHaveBeenCalled()
    expect(calibrationApi.launchDraft).toHaveBeenCalledWith(7)
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/7/launch')
  })
})

describe('CalibrationDraftWizard: ступень «Запуск»', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('запущенный черновик показывает созданные сессии ссылками (К.5)', async () => {
    routeMock.params = { id: '7', step: 'launch' }
    const card = {
      ...JSON.parse(JSON.stringify(draftBase)),
      confirmed_step: 'launch',
      launched_at: '2026-12-20T12:00',
      sessions: [{ id: 11, title: 'Backend', status: 'scheduled' },
                 { id: 12, title: 'Frontend', status: 'scheduled' }],
    }
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockResolvedValue(card)
    const w = mountWizard()
    await flushSave()
    const links = w.findAll('[data-testid="draft-launch-sessions"] a')
      .map((a) => a.attributes('data-to'))
    expect(links).toEqual(['/calibration/11', '/calibration/12'])
    // запущенный правке не подлежит: кнопок подтверждения этапов нет
    expect(w.find('[data-testid="draft-launch-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="draft-to-list"]').exists()).toBe(true)
  })
})

describe('CalibrationDraftWizard: черновик недоступен (К5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '777', step: 'composition' }
    routeMock.query = {}
  })

  it('пустое состояние называет выход — к списку калибровок; причина — только в общем канале', async () => {
    ;(calibrationApi.draft as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('404'))
    const w = mountWizard()
    await flushSave()
    const missing = w.find('[data-testid="draft-missing"]')
    expect(missing.exists()).toBe(true)
    expect(missing.text()).toContain('К списку калибровок')
    expect(w.find('[data-testid="draft-steps"]').exists()).toBe(false)
  })
})

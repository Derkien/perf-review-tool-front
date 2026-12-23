/** Типизированный доступ к API: пути строго из сгенерированной схемы (openapi-fetch),
 *  типы из OpenAPI. Источник истины — бэкенд (docs/standards).
 *  Все обёртки бросают ApiError при ошибке ответа — видам остаётся catch + errMsg.
 *  Этот слой самодостаточен: при переносе в общую админку копируется целиком. */
import type { components } from './types'
import type { ImportBatchRow, ImportDirection, ImportDraft } from '../domain/importBatch'
import type { CalibAnalytics, CalibCloseOut, CalibDraft, CalibDraftPatch, CalibDraftSaved,
               CalibFixOut, CalibLaunch, CalibOk, CalibPage, CalibPack, CalibProgress,
               CalibResults, CalibRevealOut, CalibRevoteOut, CalibSessionDetail,
               CalibStatusOut, CalibTransferOut, CalibTypeOption, CalibUser } from '../domain/calibration'
import type { SortQuery } from '../composables/useServerSort'
import type { AttentionState, StateCounts } from '../domain/attention'
import { client } from './client'
import { ApiError, notifyApiError } from './errors'

export type Employee = components['schemas']['EmployeeOut']
export type EmployeeCard = components['schemas']['EmployeeCardOut']
export type Me = components['schemas']['MeOut']
export type Cycle = { id: number; name: string; stage: string; stage_deadlines: Record<string, string>; is_locked?: boolean; period_start?: string | null; period_end?: string | null }
export type CycleAction = {
  code: string; title: string; count: number
  template?: string; employee_ids?: number[]; href?: string
}
export type CycleTransition = {
  name: string; to: string; to_label: string; label: string
  permission: string; allowed: boolean; reasons: string[]
}
export type MarkSession = {
  type_code: string
  date: string
  assessor_kind: 'self' | 'manager'
  assessor: string
  marks: number
  user_marks: number
  system_marks: number
  matrix_id?: number
  version?: number
  is_current?: boolean
}
/** тип из реестра (вкладки профиля строятся по нему) */
export type CompetencyTypeRow = { code: string; title: string; order_no: number }
export type CompetencyTypeAllRow = CompetencyTypeRow & { is_active: boolean }
/** версия схемы в селекторе истории: статус + дата последней разметки */
export type RadarVersion = {
  matrix_id: number; version: number; status: string; specialty: string
  latest_mark_date: string | null
  /** видна ли версия в интерфейсах сотрудников: активная — всегда, прочие — по
   *  флагу администратора (change competency-wave-followups) */
  is_visible: boolean
}
export type RadarItem = {
  item_id: number
  name: string
  self: number | null
  manager: number | null
  norm: number
  session_1?: number | null
  session_2?: number | null
  session_1_self?: number | null
  session_2_self?: number | null
}
export type RadarCategory = { name: string; items: RadarItem[] }
export type RadarData = {
  axis: string[]
  self: (number | null)[]
  manager: (number | null)[]
  /** полигон нормы по категориям (раньше — плоский скаляр) */
  norm: (number | null)[]
  norm_grade?: string
  categories?: RadarCategory[]
  session_1?: (number | null)[] | null
  session_2?: (number | null)[] | null
  session_1_default?: boolean[] | null
  session_2_default?: boolean[] | null
  /** самооценка сравниваемых сессий — обе стороны каждой пары (change
   *  competency-wave-followups): до четырёх контуров */
  session_1_self?: (number | null)[] | null
  session_2_self?: (number | null)[] | null
  session_1_self_default?: boolean[] | null
  session_2_self_default?: boolean[] | null
  gaps?: { item: string; self: number; manager: number; gap: number }[]
  matrices?: { id: number; type_code: string; specialty: string; version: number }[]
  versions?: RadarVersion[]
  summary?: { overestimated: string[]; growth_zones: string[]; avg_self: number; avg_manager: number }
}
/** ответственный за оценку версии в порядке назначения; capable — активен и вправе
 *  оценивать тип по учётной записи (первый способный — действующий в новых сессиях) */
export type SchemaAssessor = { employee_id: number; full_name: string; capable: boolean }
export type SchemaVersion = {
  id: number; version: number
  status: 'draft' | 'ready' | 'active' | 'deprecated' | 'archived'
  items_count: number; created_at: string | null
  /** последняя активация версии (ISO) — ставится при каждом входе в «активная»;
   *  никогда не активированная — null */
  activated_at: string | null
  /** неактивная версия: чек-лист готовности — действие активации недоступно,
   *  пока ready=false (причины — failed_checks) */
  ready?: boolean; failed_checks?: string[]
  assessors: SchemaAssessor[]
  /** видна сотрудникам (активная — всегда; архивная — никогда); переключает
   *  администратор в строке версии — ознакомление до активации */
  is_visible: boolean
  /** живые отметки по версии — подсказка архивации: «по активной версии vN уже
   *  есть разметка» */
  marks_count: number
  /** реестр требует внимания (типу некому оценивать) — подсветка версии в «Матрицах»
   *  и строк реестра в карточке (change competency-assessor-reconfirmation) */
  attention?: RegistryAttention | null
}
export type SchemaGroup = {
  type_code: string; specialty: string
  versions: SchemaVersion[]; has_draft: boolean
  /** в группе есть версия, реестр которой требует внимания */
  attention?: boolean
}
/** реестр версии требует внимания: типу некому оценивать; в записи — кто требует
 *  замены и кто без права разметки (подсветка строк реестра). null — порядка достаточно */
export type RegistryAttention = { needs_replacement: number[]; no_right: number[]
  types_without_assessor: string[] }
export type SchemasCoverageRow = {
  type_code: string; specialty: string
  status: 'active' | 'draft' | 'missing' | 'excluded'
  active_version: number | null; versions_count: number; items_count: number
  updated_at: string | null; excluded: boolean
}

export type SchemasOverview = {
  groups: SchemaGroup[]
}
/** дифф-предпросмотр пары (тип, роль): структурные детали против активной версии */
export type SchemaDiffPair = {
  type_code: string; specialty: string; items_count: number; next_version: number
  active: boolean; status: 'new' | 'changed' | 'unchanged'; active_version?: number
  /** активная версия — для скачивания из экрана «менять нечего» и ссылок обзора */
  active_id?: number
  diff?: { added: { category: string; name: string }[]; removed: { category: string; name: string }[]
          changed: { category: string; name: string; changes: string[] }[] } | null
  content_hash?: string
}
export type SchemaPreview = {
  /** есть не у всех ответов: файл, совпадающий с активными версиями, черновик не
   *  создаёт (приказ 22.12) — тогда вместо batch_id приходит identical: true */
  batch_id?: number; type: string; rows_total: number
  /** файл совпадает с активными версиями всех пар — менять нечего */
  identical?: boolean
  /** quality gate импорта: false — ошибки строк блокируют файл целиком (схемы) */
  ready?: boolean
  conflicts: { row?: number; error?: string; sheet?: string; reason?: string }[]
  month: string | null
  preview: Record<string, unknown>[]
  pairs?: SchemaDiffPair[]
  warnings: { type_code: string; specialty: string; warning: string }[]
}
export type MatrixRow = {
  type_code: string; specialty: string; item_id: number; item: string; category: string
  descriptions: Record<string, string>
  norm: number; norm_level: string | null
  self: { level: string; weight: number; date: string } | null
  manager: { level: string; weight: number; date: string } | null
}
export type CycleResult = {
  cycle: { id: number; name: string; stage: string }
  grade_at_review: string | null
  comp_summary: { hard: number | null; soft: number | null }
  achievements_table: {
    text: string; self_rating: string | null; peer_avg: number | null; peer_letter: string | null
    manager_avg: number | null; manager_letter: string | null
  }[]
  self_review: {
    id: number; achievements: { text: string; self_rating?: string | null }[]; status: string
    edit_log: { action: string; at: string; by: string; comment?: string }[]
    can_edit: boolean; can_request_edit: boolean
  } | null
  peer_stats: { num_of_peers: number; num_of_answers: number; avg_rating_num: number | null; avg_rating: string | null } | null
  manager_reviews: { role: string; assessor: string; submitted: boolean }[]
  leader_assessments: { kind: string; grade_soft: string | null; grade_hard: string | null; rating: string | null; feedback: string; status: string }[]
  decision: {
    final_rating: string | null; decision: string; grade_up: boolean; target_grade: string | null
    target_salary: number | null; raise_pct: number | null; final_comment: string | null; status: string
  } | null
}
export type PublicSettings = {
  self_min_ach: number; self_max_ach: number; self_max_chars: number
  peers_min: number; peers_max: number; grades: string[]
  letter_words: Record<string, string>; eff_param_labels: Record<string, string>
}
// типы калибровок (черновик, сессия, список) — в domain/calibration.ts (change
// calibration-session-management; BREAKING: participant_ids заменён таблицей участников)
export type Nomination = {
  id: number; employee_id: number; employee: string; grade: string; salary: number
  proposed_pct: number | null; proposed_salary: number | null; target_grade: string | null
  rationale: string; status: 'submitted' | 'approved' | 'rejected' | 'deferred'
  nominator: string; warnings: string[]; decision_comment: string; created_at: string | null
}
/** право каталога (change access-rights-matrix): base — базовый набор роли,
 *  effective — с учётом сохранённой матрицы (состояние ячейки: base && effective —
 *  «базовое», !base && effective — «добавлено», base && !effective — «снято») */
export type PermissionDef = { code: string; title: string; group: string; description: string
  base: Record<string, boolean>; effective: Record<string, boolean> }
export type PermissionsRole = { code: string; description: string; users_count: number }
export type PermissionsCatalog = {
  roles: PermissionsRole[]; superuser_role: string
  permissions: PermissionDef[]
  /** явные значения матрицы по ролям (кроме суперпользователя) */
  matrix: Record<string, Record<string, boolean>>
  /** реестр пересечений ролей (change access-role-cards): подсказки в матрице */
  intersections: { key: string; trigger_roles: string[]; restriction: string
    applies_to: string }[]
}
// --- карточка роли и «Мои права» (change access-role-cards) ---
export type RightInfo = { code: string; title: string; group: string; description: string }
/** правило пересечения ролей: part «trigger» — роль сама несёт ограничение,
 *  «other» — ограничение включается в паре с триггерной ролью */
export type RoleIntersectionInfo = { key: string; trigger_roles: string[]
  with_any_other: boolean; restriction: string; applies_to: string
  part: 'trigger' | 'other' }
export type AdminRoleRow = { code: string; description: string; users_count: number
  permissions_count: number; intersections: RoleIntersectionInfo[] }
export type RolesOverview = { superuser_role: string; roles: AdminRoleRow[] }
export type RoleComposition = { role: string; description: string; is_superuser: boolean
  users_count: number; permissions: RightInfo[]; intersections: RoleIntersectionInfo[] }
export type MyRightsData = { roles: { code: string; description: string }[]
  is_superuser: boolean; permissions: RightInfo[]
  intersections: RoleIntersectionInfo[] }
/** остаток после смены роли/блокировки: что и сколько осталось на человеке, где решается */
export type UserImpactLeftover = { key: string; label: string; count: number; to: string
  /** пересчитается автоматически (стороны сессий разметки) */
  auto?: boolean }
export type UserImpact = {
  user: { id: number; email: string; full_name: string; role: string; is_active: boolean }
  target: { role: string; is_active: boolean }
  permissions_lost: { code: string; title: string }[]
  permissions_gained: { code: string; title: string }[]
  leftovers: UserImpactLeftover[]
  /** действие невыполнимо: снятие роли администратора с себя или с последнего админа */
  blocked_by: null | 'self_admin' | 'last_admin'
}
export type AdminUserRow = {
  id: number | null; email: string; full_name: string; role: string
  is_active: boolean; has_logged_in: boolean; employee_id: number | null
  position: string; team: string
}
export type ActivityRow = {
  id: number; at: string | null; user: string; type: string; section: string
  detail: Record<string, unknown>; user_agent: string; ip: string
}
export type AuditRow = {
  id: number; at: string | null; user: string; entity: string; entity_id: string
  action: string; before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}
/** facets — варианты фильтра с числом строк («значение · N» в подписи селекта) */
export type ActivityPage = {
  items: ActivityRow[]; total: number
  facets: { section: Record<string, number>; type: Record<string, number> }
}
export type AuditPage = {
  items: AuditRow[]; total: number
  facets: { entity: Record<string, number>; action: Record<string, number> }
}

/** каталог стейт-машины (change entity-state-transitions-journal): места и переходы;
 *  в строках журнала — коды, подписи интерфейс берёт отсюда */
export type StateMachine = components['schemas']['StateMachineOut']
export type StateMachinesCatalog = components['schemas']['StateMachinesOut']
export type StateTransitionRow = components['schemas']['StateTransitionOut']
export type StateTransitionPage = components['schemas']['StateTransitionPage']
/** фильтры журнала переходов — те же параметры, что у эндпоинта */
export type StateTransitionFilter = {
  entity_type?: string; entity_id?: number; transition?: string; to_state?: string
  actor?: 'system' | 'user'; period_days?: number; q?: string
  /** записи, сделанные пакетом импорта (карточка пакета, change external-hr-events) */
  import_batch_id?: number
  page?: number; page_size?: number
  sort_by?: string; sort_order?: 'asc' | 'desc'
}

/** Сообщение пользователю из detail ответа. Отказ валидации списком «поле —
 *  причина» (Ф1: {message, errors:[{field,reason}]}) разворачивается в строки
 *  «<field>: <reason>» через «; » — иначе пользователь видел только общий
 *  заголовок отказа, причины терялись. Прочие формы — как раньше. */
export function detailToMessage(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const d = detail as { message?: unknown; errors?: unknown }
    if (typeof d.message === 'string') {
      const lines = (Array.isArray(d.errors) ? d.errors : [])
        .map((e) => (e && typeof e === 'object'
          ? `${(e as { field?: unknown }).field}: ${(e as { reason?: unknown }).reason}` : ''))
        .filter((line) => line && !line.includes('undefined'))
      if (lines.length) return lines.join('; ')
      return d.message
    }
    return 'ошибка запроса'
  }
  if (Array.isArray(detail)) {
    return detail.map((d: { loc?: unknown[]; msg?: string }) =>
      `${(d.loc || []).join('.')}: ${d.msg}`).join('; ')
  }
  return 'ошибка запроса'
}

/** Ответ API с ошибкой → журнал + ApiError (единая точка: журнал ошибок — раздел
 *  /errors, счётчик у кнопки шапки живёт на событии prtool:error-logged,
 *  тост уже показывают view). */
function raise<ErrorShape extends object>(error: ErrorShape, url: string): never {
  const message = detailToMessage((error as { detail?: unknown }).detail)
  const status = (error as { status?: number }).status
  notifyApiError(message, url, status)
  throw new ApiError(message, { status, url, detail: (error as { detail?: unknown }).detail })
}

function qs(params: Record<string, unknown>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const authApi = {
  async config(): Promise<{ auth_mode: string; keycloak_server_url: string; keycloak_realm: string; keycloak_client_id: string }> {
    const { data, error } = await client.GET('/auth/config')
    if (error) raise(error, '/auth/config')
    return data as { auth_mode: string; keycloak_server_url: string; keycloak_realm: string; keycloak_client_id: string }
  },
  async devToken(email: string, role: string): Promise<string> {
    // external — эмуляция смены роли внешним IdP (только тесты), вход через UI — обычный
    const { data, error } = await client.POST('/auth/dev-token', { body: { email, role, external: false } })
    if (error) raise(error, '/auth/dev-token')
    return data.access_token
  },
  async me(): Promise<Me> {
    const { data, error } = await client.GET('/auth/me')
    if (error) raise(error, '/auth/me')
    return data as never
  },
  /** сводка собственных прав (change access-role-cards): любой вошедший —
   *  но только свои права (Ф2) */
  async myRights(): Promise<MyRightsData> {
    const { data, error } = await client.GET('/auth/my-rights')
    if (error) raise(error, '/auth/my-rights')
    return data as never
  },
}

/** Источник руководителя подразделения (change org-unit-heads): из кадровой книги,
 *  выведен из линейных руководителей сотрудников, назначен у нас (ИО до прихода кадра) */
export type OrgUnitHeadSource = 'package' | 'derived' | 'manual'

/** Подразделение из «Оргструктуры»: уровень — глубина в дереве; сотрудники —
 *  активные в самом подразделении и с вложенными; руководитель — не более одного */
export type OrgUnit = {
  id: number; parent_id: number | null; name: string; kind: string; path: string
  level: number; employees: number; employees_total: number
  head_employee_id: number | null; head_name: string | null
  head_source: OrgUnitHeadSource | null
}

export type OrgUnitHead = Pick<OrgUnit, 'id' | 'head_employee_id' | 'head_name' | 'head_source'>

/** Уровень оргструктуры — запись справочника-цепочки (change org-structure-configurable):
 *  первый без родителя, порядок — по цепочке; units — подразделений на уровне
 *  (уровень подразделения — его глубина в дереве) */
export type OrgLevel = { id: number; name: string; parent_id: number | null; units: number }

/** Последствия кадрового пакета для руководителей подразделений — предпросмотр
 *  (только изменения; невыведенные называются всегда) */
export type UnitHeadsPreview = {
  set: { path: string; source: OrgUnitHeadSource; employee_id: number | null; employee_name: string }[]
  /** назначение у нас снимается: кем заменяется и с каким источником */
  clears_manual: { path: string; former_employee_name: string; new_employee_name: string
    new_source: OrgUnitHeadSource }[]
  unresolved: { path: string; reason: string }[]
  /** кому линейный руководитель достроится по подразделению */
  managers_filled: { employee_id: number | null; employee_name: string; manager_id: number | null
    manager_name: string }[]
}

export const ORG_UNIT_HEAD_SOURCE: Record<OrgUnitHeadSource, string> = {
  package: 'из книги', derived: 'выведен', manual: 'назначен у нас',
}

export const staffApi = {
  async listEmployees(params?: { org_unit_id?: number; grade?: string; functional_group?: string; position_id?: number; amt_code_id?: number; manager_id?: number; has_open_assessment?: boolean; active?: boolean; q?: string; scope?: 'mine' | 'team' | 'all'; can_start_assessment?: boolean }): Promise<Employee[]> {
    const { data, error } = await client.GET('/staff/employees', { params: { query: params as never } })
    if (error) raise(error, '/staff/employees')
    return data as never
  },
  async orgUnits(): Promise<OrgUnit[]> {
    const { data, error } = await client.GET('/staff/org-units')
    if (error) raise(error, '/staff/org-units')
    return data as never
  },
  /** назначить руководителя подразделения у нас или снять назначение (null) */
  async setOrgUnitHead(unitId: number, employeeId: number | null): Promise<OrgUnitHead> {
    const { data, error } = await client.PUT('/staff/org-units/{unit_id}/head', {
      params: { path: { unit_id: unitId } }, body: { employee_id: employeeId },
    })
    if (error) raise(error, '/staff/org-units/{unit_id}/head')
    return data as never
  },
  // --- уровни оргструктуры — справочник (правки — право настроек; каждое изменение — аудит)
  async orgLevels(): Promise<OrgLevel[]> {
    const { data, error } = await client.GET('/staff/org-levels')
    if (error) raise(error, '/staff/org-levels')
    return data as OrgLevel[]
  },
  /** новый уровень — в конец цепочки */
  async addOrgLevel(name: string): Promise<OrgLevel> {
    const { data, error } = await client.POST('/staff/org-levels', { body: { name } })
    if (error) raise(error, '/staff/org-levels')
    return data as OrgLevel
  },
  async renameOrgLevel(id: number, name: string): Promise<OrgLevel> {
    const { data, error } = await client.PATCH('/staff/org-levels/{level_id}', {
      params: { path: { level_id: id } }, body: { name },
    })
    if (error) raise(error, '/staff/org-levels/{level_id}')
    return data as OrgLevel
  },
  /** на одну позицию по цепочке; ответ — вся цепочка в новом порядке */
  async moveOrgLevel(id: number, direction: 'up' | 'down'): Promise<OrgLevel[]> {
    const { data, error } = await client.POST('/staff/org-levels/{level_id}/move', {
      params: { path: { level_id: id } }, body: { direction },
    })
    if (error) raise(error, '/staff/org-levels/{level_id}/move')
    return data as OrgLevel[]
  },
  /** только пустой и только последний в цепочке — иначе сервер отвечает 409 с причиной */
  async deleteOrgLevel(id: number): Promise<void> {
    const { error } = await client.DELETE('/staff/org-levels/{level_id}', {
      params: { path: { level_id: id } },
    })
    if (error) raise(error, '/staff/org-levels/{level_id}')
  },
  async card(id: number | string): Promise<EmployeeCard> {
    const { data, error } = await client.GET('/staff/employees/{employee_id}', {
      params: { path: { employee_id: Number(id) } },
    })
    if (error) raise(error, '/staff/employees/{employee_id}')
    return data as never
  },
  async salaryHistory(id: number | string): Promise<{ date: string; salary: number; premium_pct: number; grade: string | null; reason: string; source: string }[]> {
    const { data, error } = await client.GET('/staff/employees/{employee_id}/salary-history', {
      params: { path: { employee_id: Number(id) } },
    })
    if (error) raise(error, '/staff/employees/{employee_id}/salary-history')
    return data as never
  },
  async setTraffic(id: number | string, body: { month: string; value: number; comment: string; correction_plan?: string; dismissal_date?: string | null }): Promise<{ ok: boolean; zone: string }> {
    const { data, error } = await client.POST('/staff/employees/{employee_id}/traffic', {
      params: { path: { employee_id: Number(id) } },
      body: { correction_plan: '', ...body },
    })
    if (error) raise(error, '/staff/employees/{employee_id}/traffic')
    return data as { ok: boolean; zone: string }
  },
}

/** Выбор пиров сотрудника — один формат у базы и у выбора цикла (контракт ночь-4):
 *  selected — что выбрал сам сотрудник, manager_added — что добавил руководитель
 *  (у них locked=true — сотрудник снять не может), merged.final — итоговый набор. */
type PeerSelection = components['schemas']['PeerSetOut']

export const reviewsApi = {
  async cycles(): Promise<Cycle[]> {
    const { data, error } = await client.GET('/reviews/cycles')
    if (error) raise(error, '/reviews/cycles')
    return data as Cycle[]
  },
  async publicSettings(): Promise<PublicSettings> {
    const { data, error } = await client.GET('/admin/settings/public')
    if (error) raise(error, '/admin/settings/public')
    return data as never
  },
  async advanceStage(cycleId: number): Promise<{ id: number; stage: string; transition: string }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/advance-stage', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/advance-stage')
    return data as never
  },
  async createCycle(body: { name: string; stage?: string; stage_deadlines?: Record<string, string>; prev_cycle_id?: number | null }): Promise<{ id: number }> {
    const { data, error } = await client.POST('/reviews/cycles', {
      body: { stage: 'preparation', stage_deadlines: {}, ...body },
    })
    if (error) raise(error, 'POST /reviews/cycles')
    return data as never
  },
  async transitions(cycleId: number): Promise<{ stage: string; stage_label: string; transitions: CycleTransition[] }> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/transitions', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/transitions')
    return data as never
  },
  async applyTransition(cycleId: number, name: string,
                        preflightDecisions?: { employee_id: number; decision: string }[],
                        reason?: string, comment?: string)
    : Promise<{ id: number; stage: string; transition: string }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/transition/{name}', {
      params: { path: { cycle_id: cycleId, name } },
      body: {
        ...(preflightDecisions ? { preflight_decisions: preflightDecisions } : {}),
        ...(reason ? { reason } : {}),
        ...(comment ? { comment } : {}),
      } as never,
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/transition/{name}')
    return data as never
  },
  /** Preflight-отчёт по ассесментам участников цикла (change 5): решения —
   * только возможные в состоянии сотрудника (приказ 22.12). */
  async competencyPreflight(cycleId: number): Promise<{
    cycle_id: number; freshness_days: number
    rows: { employee_id: number; name: string; grade: string
            suggested: string; min_period_blocked?: boolean; no_assessor_types?: string[]
            /** отложен решением «не включать сейчас» — вне состава цикла, но в отчёте (до-джойн) */
            deferred?: boolean
            /** решения, возможные в состоянии сотрудника, со строкой «что произойдёт» */
            allowed_decisions: { decision: string; effect: string }[]
            /** недопустимые решения — с причиной (интерфейс их не показывает) */
            blocked_decisions: { decision: string; reason: string }[]
            /** активные сессии — в работе и на утверждении (запуск при любой отклоняется) */
            open_sessions: { session_id: number; goal: string; status: string; deadline: string
                             age_days: number | null
                             /** устаревшие версии снапшота — поимённо */
                             stale_versions: { matrix_id: number; type_code: string
                                               role: string; version: number; status: string }[]
                             urgent: boolean }[]
            /** свежий результат: обе стороны закрыты реальной оценкой в окне свежести */
            fresh_sessions: { session_id: number; goal: string; status: string
                              closed_at: string | null
                              sides: Record<string, { covered: number; total: number
                                                     complete: boolean }> }[]
            /** дубли — открытые задания ассесмента вне запускаемого цикла */
            duplicate_assignment_ids: number[]; duplicates_outside_cycle: number }[]
  }> {
    const { data, error } = await client.GET('/admin/cycles/{cycle_id}/competency-preflight', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/admin/cycles/{cycle_id}/competency-preflight')
    return data as never
  },
  /** До-джойн: применить решение preflight одному сотруднику в идущий цикл
   * (с подготовки — order:36; недопустимое в состоянии решение — 422 сервера). */
  async preflightApply(cycleId: number, employeeId: number,
                       decision: string): Promise<{ applied: Record<string, number[]> }> {
    const { data, error } = await client.POST('/admin/cycles/{cycle_id}/competency-preflight/apply', {
      params: { path: { cycle_id: cycleId } },
      body: { employee_id: employeeId, decision } as never,
    })
    if (error) raise(error, '/admin/cycles/{cycle_id}/competency-preflight/apply')
    return data as never
  },
  async cancelCycle(cycleId: number): Promise<{ id: number; stage: string; transition: string }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/cancel', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/cancel')
    return data as never
  },
  async participants(cycleId: number): Promise<{
    cycle_id: number; included_count: number
    excluded: { employee_id: number; full_name: string; note: string; at: string | null }[]
  }> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/participants', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/participants')
    return data as never
  },
  async excludeParticipants(cycleId: number, employeeIds: number[], reason: string, comment = ''): Promise<{ cycle_id: number; excluded: number }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/participants/exclude', {
      params: { path: { cycle_id: cycleId } }, body: { employee_ids: employeeIds, reason, comment },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/participants/exclude')
    return data as never
  },
  async includeParticipants(cycleId: number, employeeIds: number[]): Promise<{ cycle_id: number; included: number }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/participants/include', {
      params: { path: { cycle_id: cycleId } },
      body: { employee_ids: employeeIds, reason: '', comment: '' },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/participants/include')
    return data as never
  },
  async broadcast(cycleId: number, body: { employee_ids: number[]; template: string; text?: string }): Promise<{ sent: number; template: string }> {
    const { data, error } = await client.POST('/reviews/cycles/{cycle_id}/notify', {
      params: { path: { cycle_id: cycleId } }, body: { text: '', ...body },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/notify')
    return data as never
  },
  async cycleActions(cycleId: number): Promise<CycleAction[]> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/actions', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/actions')
    return data as never
  },
  // return_comment / returned_at — анкета возвращена руководителем: что доработать
  // (change self-review-acceptance); peers / can_submit / submit_blockers /
  // closed_reason — контракт ночь-4: пиры видны и у отправленной анкеты, отправку
  // гейтит сервер (клиент не подменяет), до старта сбора — причина закрытия формы
  async mySelf(cycleId: number): Promise<{ id?: number; achievements: { text: string; self_rating?: string | null }[]; status: string; return_comment: string | null; returned_at: string | null;
    peers: { id: number; name: string; locked: boolean }[]; can_submit: boolean;
    submit_blockers: string[]; closed_reason: string | null }> {
    const { data, error } = await client.GET('/reviews/self/mine', {
      params: { query: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/self/mine')
    return data as never
  },
  async saveSelf(body: { cycle_id: number; achievements: { text: string; self_rating?: string | null }[]; submit: boolean }): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/reviews/self', { body })
    if (error) raise(error, '/reviews/self')
    return data as never
  },
  /** реестр «Анкеты цикла» (change self-review-acceptance): цикл обязателен;
   *  scope=to_accept — очередь руководителя (submitted моих подчинённых) */
  async selfReviews(cycleId: number, query: Omit<SelfReviewRegistryQuery, 'cycle_id'> = {}): Promise<SelfReviewRegistry> {
    const { data, error } = await client.GET('/reviews/self-reviews', {
      params: { query: { cycle_id: cycleId, ...query } },
    })
    if (error) raise(error, '/reviews/self-reviews')
    return data as SelfReviewRegistry
  },
  /** одна анкета реестра — текст для окна «Исправить» и причина возврата */
  async selfReview(id: number): Promise<SelfReviewCard> {
    const { data, error } = await client.GET('/reviews/self-reviews/{self_review_id}', {
      params: { path: { self_review_id: id } },
    })
    if (error) raise(error, '/reviews/self-reviews/{self_review_id}')
    return data as SelfReviewCard
  },
  async acceptSelfReview(id: number): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/reviews/self-reviews/{self_review_id}/accept', {
      params: { path: { self_review_id: id } },
    })
    if (error) raise(error, '/reviews/self-reviews/{self_review_id}/accept')
    return data as never
  },
  async returnSelfReview(id: number, comment: string): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/reviews/self-reviews/{self_review_id}/return', {
      params: { path: { self_review_id: id } }, body: { comment },
    })
    if (error) raise(error, '/reviews/self-reviews/{self_review_id}/return')
    return data as never
  },
  async reopenSelfReview(id: number, reason: string, comment = ''): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/reviews/self-reviews/{self_review_id}/reopen', {
      params: { path: { self_review_id: id } }, body: { reason, comment },
    })
    if (error) raise(error, '/reviews/self-reviews/{self_review_id}/reopen')
    return data as never
  },
  async correctSelfReview(id: number, body: { achievements: { text: string; self_rating?: string | null }[]; comment: string }): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/reviews/self-reviews/{self_review_id}/correction', {
      params: { path: { self_review_id: id } }, body,
    })
    if (error) raise(error, '/reviews/self-reviews/{self_review_id}/correction')
    return data as never
  },
  /** принятые → на оценку пиров; без пиров — не отправлены (blocked, HTTP 200) */
  async sendSelfReviews(ids: number[]): Promise<{ sent: number; blocked: { id: number; employee_name: string; reason: string }[] }> {
    const { data, error } = await client.POST('/reviews/self-reviews/send', { body: { ids } })
    if (error) raise(error, '/reviews/self-reviews/send')
    return data as never
  },
  /** гайд стадии цикла для карточки: что происходит, кто что делает, рабочие места
   *  (route — адрес, perm — право входа, count — счётчик или null) */
  async cycleGuide(cycleId: number): Promise<{ stage: string; stage_label: string; description: string; who_does_what: string[]; workbench: { title: string; route: string; perm: string | null; count: number | null }[] }> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/guide', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/guide')
    return data as never
  },
  /** живая проверка состава запущенного цикла (тот же отчёт, что у мастера запуска) */
  async cycleCheck(cycleId: number): Promise<Record<string, unknown>> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/check', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/check')
    return data as Record<string, unknown>
  },
  async peerCandidates(cycleId: number): Promise<{ mandatory: { id: number; name: string }[]; others: { id: number; name: string; team: string }[]; limits: { min: number; max: number } }> {
    const { data, error } = await client.GET('/reviews/peer-candidates', {
      params: { query: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/peer-candidates')
    return data as never
  },
  async savePeers(cycleId: number, peerIds: number[]): Promise<{ id: number; merged: { final: number[] } }> {
    const { data, error } = await client.PUT('/reviews/peer-selections', {
      body: { cycle_id: cycleId, peer_ids: peerIds },
    })
    if (error) raise(error, '/reviews/peer-selections')
    return data as never
  },
  async managerEditPeers(employeeId: number, body: { cycle_id: number; add_ids: number[]; remove_ids: number[] }): Promise<{ merged: { selected: number[]; added: number[]; removed: number[]; final: number[] } }> {
    const { data, error } = await client.PUT('/reviews/peer-selections/{employee_id}', {
      params: { path: { employee_id: employeeId } }, body,
    })
    if (error) raise(error, '/reviews/peer-selections/{employee_id}')
    return data as never
  },
  /** База пиров сотрудника — источник для новых циклов (приказ 22.12: «базовые
   *  значения пиров… в цикле набор может корректироваться»); PUT несёт итоговый
   *  список целиком (PeerBaseIn). Права решает сервер: свой — сотрудник,
   *  подчинённых — рукль */
  async peerBase(employeeId: number): Promise<PeerSelection> {
    const { data, error } = await client.GET('/reviews/peer-base', {
      params: { query: { employee_id: employeeId } },
    })
    if (error) raise(error, '/reviews/peer-base')
    return data as PeerSelection
  },
  async savePeerBase(employeeId: number, selectedPeerIds: number[]): Promise<PeerSelection> {
    const { data, error } = await client.PUT('/reviews/peer-base', {
      params: { query: { employee_id: employeeId } },
      body: { selected_peer_ids: selectedPeerIds },
    })
    if (error) raise(error, '/reviews/peer-base')
    return data as PeerSelection
  },
  /** Выбор пиров конкретного цикла — тот же формат, что у базы; правки цикла
   *  идут прежними savePeers (сам сотрудник) / managerEditPeers (руководитель) */
  async peerSelections(employeeId: number, cycleId: number): Promise<PeerSelection> {
    const { data, error } = await client.GET('/reviews/peer-selections', {
      params: { query: { employee_id: employeeId, cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/peer-selections')
    return data as PeerSelection
  },
  async sendAssignments(body: { cycle_id: number; employee_ids: number[] }): Promise<{ created: number; notified: number }> {
    const { data, error } = await client.POST('/reviews/peer-assignments/send', { body })
    if (error) raise(error, '/reviews/peer-assignments/send')
    return data as never
  },
  async submitPeerReview(assignmentId: number, body: { ratings: { ach_index: number; letter: string }[]; free_text: string }): Promise<{ id: number }> {
    const { data, error } = await client.POST('/reviews/peer-reviews/{assignment_id}', {
      params: { path: { assignment_id: assignmentId } }, body: body as never,
    })
    if (error) raise(error, '/reviews/peer-reviews/{assignment_id}')
    return data as never
  },
  async requestSelfEdit(selfReviewId: number, comment: string): Promise<{ ok: boolean; status: string }> {
    const { data, error } = await client.POST('/reviews/self/{self_review_id}/edit-request', {
      params: { path: { self_review_id: selfReviewId }, query: { comment } },
    })
    if (error) raise(error, '/reviews/self/{self_review_id}/edit-request')
    return data as never
  },
  async result(cycleId: number, employeeId: number | string): Promise<CycleResult> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/result', {
      params: { path: { cycle_id: cycleId }, query: { employee_id: Number(employeeId) } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/result')
    return data as CycleResult
  },
  async peerStats(cycleId: number, employeeId?: number): Promise<Record<string, unknown>[]> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/peer-stats', {
      params: { path: { cycle_id: cycleId }, query: { employee_id: employeeId } as never },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/peer-stats')
    return data as Record<string, unknown>[]
  },
  async dashboard(cycleId: number): Promise<Record<string, unknown>> {
    const { data, error } = await client.GET('/reviews/cycles/{cycle_id}/dashboard', {
      params: { path: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/reviews/cycles/{cycle_id}/dashboard')
    return data as Record<string, unknown>
  },
}

/** цель запуска сессии — код, название и срок из API: единственный источник
 *  названий для интерфейсов (change competency-wave-followups) */
export type SessionGoal = { code: string; label: string; deadline_days: number }

/** итог соответствия сессии — «зачёт/незачёт нормы» по сторонам (тот же расчёт,
 *  что в деталях): зачтено из всех пунктов; сторона без отметок — null, сессия
 *  без результата — null */
export type SessionResult = {
  self: { met: number; total: number } | null
  manager: { met: number; total: number } | null
}

/** строка перечня «Оценивающие» — сотрудник × версия × тип; статус назначения
 *  производный, как в диалоге реестра версии */
export type AssessorAssignmentRow = {
  employee_id: number; employee_name: string; email: string
  matrix_id: number; type_code: string; specialty: string; version: number
  matrix_status: string
  /** роль учётки, которая оценивает тип (кто годится в ответственные) */
  role: string
  status: 'active' | 'needs_replacement' | 'no_right'
  /** открытые сессии по версии снапшота */
  open_sessions: number
}
export type AssessorRegistryPage = {
  items: AssessorAssignmentRow[]; total: number
  /** числа плашек под фильтрами сотрудника и версии */
  counts: { needs_replacement: number; no_right: number; with_open: number }
  /** варианты фильтров — по всему перечню */
  options: {
    employees: { employee_id: number; employee_name: string }[]
    matrices: { id: number; type_code: string; version: number; status: string }[]
  }
}

/** Следствие правки реестра ответственных версии для её открытых сессий: где
 *  сменился действующий (id — имена подставляет интерфейс из списка сотрудников)
 *  и скольким сессиям вошли запасные. Приходит с назначением и удалением. */
export type RegistryEffects = {
  assignments_created: number
  assignments_cancelled: number
  /** имена — с бэка: уволенного прежнего действующего нет в кадровом списке
   *  фронта (там только активные), по id интерфейс показал бы «#4» */
  acting_changed: { session_id: number; employee_id: number; employee_name: string | null
    type_code: string; former_employee_id: number | null; former_employee_name: string | null
    acting_employee_id: number | null; acting_employee_name: string | null }[]
  spares_added: number
  /** стороны, подтверждённые убранным, — ушли на повторное подтверждение
   *  (change competency-assessor-reconfirmation) */
  reconfirmed_sides?: ImpactRef[]
}

/** сессия и её сотрудник в превью воздействия (change
 *  competency-assessor-reconfirmation): ссылка ведёт в блок сессии карточки */
export type ImpactRef = { session_id: number; employee_id: number; employee_name: string | null }
export type RestoreRef = ImpactRef & { reason: 'подтверждена преемником' | 'изменена преемником' }
/** превью воздействия снятия или возврата ответственного по типу версии */
export type AssessorImpactType = {
  in_registry: boolean; capable: boolean
  /** его открытые задания оценки (закроются при снятии) */
  open_assignments: (ImpactRef & { id: number; status: string })[]
  /** подтверждённые им стороны живых сессий — уйдут на повторное подтверждение */
  confirmed_sides: (ImpactRef & { type_code: string; status: string })[]
  restorable: ImpactRef[]; not_restorable: RestoreRef[]
  capable_left: { employee_id: number; full_name: string }[]
  /** принять оценку некому: убирать нельзя, пока не назначат замену */
  no_one_left: boolean; stuck_sessions: ImpactRef[]
}
export type AssessorImpact = { employee_id: number; employee_name: string | null
  active: boolean; types: Record<string, AssessorImpactType> }

export const competenciesApi = {
  /** matrixId — селектор версий; compareSessionIds — сравнение сессий-пар (≤2, v2). */
  async radar(employeeId: number | string, kind: string, compareSessionIds?: number[],
              normGrade?: string, matrixId?: number): Promise<RadarData> {
    const { data, error } = await client.GET('/competencies/employees/{employee_id}/radar', {
      params: {
        path: { employee_id: Number(employeeId) },
        query: {
          type_code: kind,
          compare_session_ids: compareSessionIds?.length
            ? compareSessionIds.join('|') : undefined,
          norm_grade: normGrade,
          matrix_id: matrixId,
        },
      },
    })
    if (error) raise(error, '/competencies/employees/{employee_id}/radar')
    return data as RadarData
  },
  async matrix(employeeId: number | string, kind: string): Promise<MatrixRow[]> {
    const { data, error } = await client.GET('/competencies/employees/{employee_id}/matrix', {
      params: { path: { employee_id: Number(employeeId) }, query: { type_code: kind } },
    })
    if (error) raise(error, '/competencies/employees/{employee_id}/matrix')
    return data as MatrixRow[]
  },
  /** История разметок — те же сессии-пары, что assessmentSessions; includeHidden —
   *  со скрытыми (режим «показать скрытые» администратора, change
   *  competency-wave-followups). */
  async sessions(employeeId: number | string, includeHidden = false): Promise<MarkSession[]> {
    return this.assessmentSessions(Number(employeeId), includeHidden) as never
  },
  async dynamics(employeeId: number | string, kind?: string): Promise<{ date: string; avg_weight: number; items: number }[]> {
    const { data, error } = await client.GET('/competencies/employees/{employee_id}/dynamics', {
      params: { path: { employee_id: Number(employeeId) }, query: { type_code: kind } },
    })
    if (error) raise(error, '/competencies/employees/{employee_id}/dynamics')
    return data as never
  },
  async createMark(body: {
    employee_id: number; item_id: number; level: string
    session_id?: number
    assessed_on?: string | null; comment?: string; ipr_note?: string | null
    assessor_kind?: 'self' | 'manager'
    /** вид причины корректировки закрытой сессии (обязателен при ней) */
    correction_kind?: CorrectionKind
    /** пояснение: обязательный текст для decision/other, остальным необязателен (≤ 500) */
    correction_reason?: string
  }): Promise<{ id: number; updated: boolean }> {
    const { data, error } = await client.POST('/competencies/marks', {
      body: { comment: '', assessor_kind: 'manager', ...body },
    })
    if (error) raise(error, '/competencies/marks')
    return data as never
  },
  /** Сессия по id (v2): строки-пары обеих сторон + нормы + сводка категорий. */
  async sessionDetail(sessionId: number): Promise<{
    id: number; employee_id: number; goal: string; status: string
    rows: {
      item_id: number; item: string; category: string
      self_level: string | null; manager_level: string | null
      self_default?: boolean; manager_default?: boolean
      norm: number; self_meets: boolean | null; manager_meets: boolean | null
    }[]
    categories: Record<'self' | 'manager',
      { category: string; items: number; failed: number; diff: number }[]>
    /** полнота сторон: сколько пунктов отмечено пользователем и сколько закрыто системой */
    counts: Record<'self' | 'manager', { total: number; user: number; system: number }>
  }> {
    const { data, error } = await client.GET('/competencies/assessment-sessions/{session_id}', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, 'GET /competencies/assessment-sessions/{session_id}')
    return data as never
  },
  async deleteSession(sessionId: number, hard = false, reason = '', comment = ''): Promise<{ ok: boolean; action: string }> {
    const { data, error } = await client.DELETE('/competencies/assessment-sessions/{session_id}', {
      params: { path: { session_id: sessionId }, query: { hard } },
      body: { reason, comment },
    })
    if (error) raise(error, 'DELETE /competencies/assessment-sessions/{session_id}')
    return data as never
  },
  async restoreSession(sessionId: number): Promise<{ ok: boolean }> {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/restore', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, '/competencies/assessment-sessions/{session_id}/restore')
    return data as never
  },
  /** XLSX сессии: blob через клиент с авторизацией (прямой <a href> без токена не работает). */
  async sessionXlsx(sessionId: number): Promise<Blob> {
    const { data, error } = await client.GET('/competencies/assessment-sessions/{session_id}/xlsx', {
      params: { path: { session_id: sessionId } },
      parseAs: 'blob',
    })
    if (error) raise(error, '/competencies/assessment-sessions/{session_id}/xlsx')
    return data as Blob
  },
  /** Сравнение пар: 1-2 сессии одним файлом. */
  async xlsxCompare(sessionIds: number[]): Promise<Blob> {
    const { data, error } = await client.POST('/competencies/assessment-sessions/xlsx-compare', {
      body: { session_ids: sessionIds } as never,
      parseAs: 'blob',
    })
    if (error) raise(error, '/competencies/assessment-sessions/xlsx-compare')
    return data as Blob
  },

  // --- Схемы матриц как конфигурация: версии draft → active → archived ---

  /** Пункты конкретной версии схемы (read-only просмотр, включая исторические). */
  async matrixItems(matrixId: number): Promise<{ id: number; matrix_id: number; name: string; category: string; description: string; order_no: number; level_descriptions: Record<string, string> }[]> {
    const { data, error } = await client.GET('/competencies/matrices/{matrix_id}/items', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/matrices/{matrix_id}/items')
    return data as never
  },
  /** Словарь целей запуска — названия для интерфейсов и список, которым
   *  валидируется запуск, из одного источника. */
  async sessionGoals(): Promise<SessionGoal[]> {
    const { data, error } = await client.GET('/competencies/session-goals')
    if (error) raise(error, '/competencies/session-goals')
    return data as never
  },
  async schemas(): Promise<SchemasOverview> {
    const { data, error } = await client.GET('/competencies/schemas')
    if (error) raise(error, '/competencies/schemas')
    return data as never
  },
  /** XLSX-шаблон схемы (лист «Матрица» + инструкция). */
  async schemaTemplate(opts: { filled?: boolean } = {}): Promise<Blob> {
    const { data, error } = await client.GET('/competencies/schemas/template', {
      params: { query: { ...(opts.filled ? { filled: 1 } : {}) } }, parseAs: 'blob',
    })
    if (error) raise(error, '/competencies/schemas/template')
    return data as Blob
  },
  /** Панель «Покрытие схем»: строка на каждую пару тип × роль кадровых данных. */
  async schemasCoverage(): Promise<SchemasCoverageRow[]> {
    const { data, error } = await client.GET('/competencies/schemas/coverage')
    if (error) raise(error, '/competencies/schemas/coverage')
    return data as never
  },
  /** Сессии ассесмента (change 3): запуск с целью и гейтами; утверждающего можно
   *  назначить явно (без него — правило бэка: цепочка руководителей). */
  /** opts.conflictResolution — при активной сессии (в работе или на утверждении):
   *  notify — оповещение без запуска (ответ launched: false, status — состояние
   *  прежней сессии), force_close — прежняя закрывается и запускается новая */
  async createSession(employeeId: number, goal: string, reason: string = '',
                      opts: { conflictResolution?: 'notify' | 'force_close'
                              approverUserId?: number | null } = {})
    : Promise<{ id: number; goal: string; deadline: string; matrix_ids: number[]
                bypass_reason: string | null
                launched?: boolean; notified?: number; status?: string }> {
    const { data, error } = await client.POST('/competencies/assessment-sessions', {
      body: { employee_id: employeeId, goal, reason,
              conflict_resolution: opts.conflictResolution,
              ...(opts.approverUserId != null && { approver_user_id: opts.approverUserId }) } as never,
    })
    if (error) raise(error, 'POST /competencies/assessment-sessions')
    return data as never
  },
  /** Диалог запуска сессии: можно ли запустить (block — причина, единое правило
   *  с фильтром «можно запустить»), утверждающий по умолчанию и кандидаты —
   *  цепочка руководителей; default_user_id null — утверждает администратор. */
  async launchInfo(employeeId: number): Promise<{
    block: { kind: 'open_session' | 'no_executors' | 'min_period'; message: string
             session_id?: number } | null
    default_user_id: number | null
    candidates: { user_id: number; full_name: string; reason: string }[] }> {
    const { data, error } = await client.GET('/competencies/employees/{employee_id}/launch-info', {
      params: { path: { employee_id: employeeId } },
    })
    if (error) raise(error, 'GET /competencies/employees/{employee_id}/launch-info')
    return data as never
  },
  /** Открытые сессии ассесмента подчинённых (line/func) — хвосты дашборда. */
  async subordinateOpenSessions(): Promise<
    { session_id: number; employee_id: number; name: string; goal: string
      deadline: string; age_days: number | null; urgent: boolean }[]> {
    const { data, error } = await client.GET('/competencies/subordinate-open-sessions')
    if (error) raise(error, '/competencies/subordinate-open-sessions')
    return data as never
  },
  /** includeHidden — со скрытыми сессиями (пометка hidden), только с правом
   *  удаления и восстановления сессий: режим «показать скрытые» администратора */
  async assessmentSessions(employeeId: number, includeHidden = false) {
    const { data, error } = await client.GET('/competencies/employees/{employee_id}/assessment-sessions', {
      params: { path: { employee_id: employeeId }, query: { include_hidden: includeHidden || undefined } },
    })
    if (error) raise(error, 'GET /competencies/assessment-sessions')
    return data as never
  },
  /** Сессии на утверждении для хаба: утверждающему — его, админу — все. */
  async approvalQueue(): Promise<ApprovalQueueRow[]> {
    const { data, error } = await client.GET('/competencies/approval-queue')
    if (error) raise(error, 'GET /competencies/approval-queue')
    return data as never
  },
  /** «Требует разбора» для хаба: сессии с системными оценками или принудительно
   *  закрытой стороной, разбор которых не закрыт. */
  async reviewQueue(): Promise<ReviewQueueRow[]> {
    const { data, error } = await client.GET('/competencies/review-queue')
    if (error) raise(error, 'GET /competencies/review-queue')
    return data as never
  },
  /** Анкеты ассесментов (активные сессии с полнотой сторон): подчинённые, админу — все. */
  async questionnaires(): Promise<QuestionnaireRow[]> {
    const { data, error } = await client.GET('/competencies/questionnaires')
    if (error) raise(error, 'GET /competencies/questionnaires')
    return data as never
  },
  /** Подтверждение стороны-анкеты исполнителем (v2: вместо автозакрытия по полноте). */
  async confirmSessionSide(sessionId: number, role: string, typeCode: string | null) {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/confirm', {
      params: { path: { session_id: sessionId } },
      body: { role, type_code: typeCode },
    })
    if (error) raise(error, 'POST /competencies/assessment-sessions/confirm')
    return data as never
  },
  /** «Оставить на этой сессии» (change competency-assessor-exception): разрешение
   *  действующему без права роли — одна сторона, до закрытия сессии; причина
   *  обязательна (422), отказы 409/403 — тексты бэка показывает глобальный тост. */
  async grantPermission(sessionId: number, typeCode: string, reason: string):
    Promise<{ side: SessionSide | null; created: boolean }> {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/permission', {
      params: { path: { session_id: sessionId } },
      body: { type_code: typeCode, reason } as never,
    })
    if (error) raise(error, '/competencies/assessment-sessions/{session_id}/permission')
    return data as never
  },
  /** Отмена разрешения — с причиной (Ф6): сторона снова «под угрозой срыва»,
   *  задание исполнителя отменяется; 409 — действующего разрешения нет. */
  async revokePermission(sessionId: number, typeCode: string, reason: string, comment = ''):
    Promise<{ side: SessionSide | null; cancelled: boolean }> {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/permission/revoke', {
      params: { path: { session_id: sessionId } },
      body: { type_code: typeCode, reason, comment } as never,
    })
    if (error) raise(error, '/competencies/assessment-sessions/{session_id}/permission/revoke')
    return data as never
  },
  /** Комментарий оценивающего к этапу стороны: 1–500 символов, пустой — снять
   *  (допустимо в черновике); обязателен к завершению стороны. */
  async saveSideComment(sessionId: number, role: string, typeCode: string, comment: string) {
    const { data, error } = await client.PUT('/competencies/assessment-sessions/{session_id}/comment', {
      params: { path: { session_id: sessionId } },
      body: { role, type_code: typeCode, comment },
    })
    if (error) raise(error, 'PUT /competencies/assessment-sessions/comment')
    return data as never
  },
  /** Утверждение сессии утверждающим/админом. */
  async approveSession(sessionId: number) {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/approve', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, 'POST /competencies/assessment-sessions/approve')
    return data as never
  },
  /** Возврат анкеты в работу (комментарий обязателен). */
  async returnSessionSide(sessionId: number, role: string, typeCode: string | null,
                          comment: string) {
    const { data, error } = await client.POST('/competencies/assessment-sessions/{session_id}/return', {
      params: { path: { session_id: sessionId } },
      body: { role, type_code: typeCode, comment },
    })
    if (error) raise(error, 'POST /competencies/assessment-sessions/return')
    return data as never
  },
  async assessmentSessionDetail(sessionId: number) {
    const { data, error } = await client.GET('/competencies/assessment-sessions/{session_id}', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, 'GET /competencies/assessment-sessions/{session_id}')
    return data as never
  },
  /** Лента всех событий сессии (приказ 22.12, order:21): переходы статуса и
   *  сторон, отметки, комментарии, ответственные, дедлайн — кто, когда и что. */
  async assessmentSessionHistory(sessionId: number): Promise<SessionHistory> {
    const { data, error } = await client.GET('/competencies/assessment-sessions/{session_id}/history', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, 'GET /competencies/assessment-sessions/{session_id}/history')
    return data as never
  },

  /** Исключить пары тип:role из квалификации — с причиной (Ф6, задания разметки
   *  их не требуют); причина хранится в настройках рядом с парой. */
  async coverageExclude(pairs: string[], reason: string, comment = ''): Promise<{ excluded: string[] }> {
    const { data, error } = await client.POST('/competencies/schemas/coverage/exclude', { body: { pairs, reason, comment } })
    if (error) raise(error, '/competencies/schemas/coverage/exclude')
    return data as never
  },
  /** Вернуть пары в квалификацию. */
  async coverageInclude(pairs: string[]): Promise<{ excluded: string[] }> {
    const { data, error } = await client.POST('/competencies/schemas/coverage/include', { body: { pairs } })
    if (error) raise(error, '/competencies/schemas/coverage/include')
    return data as never
  },
  /** Масс-файл разметки по выбранным парам: скелеты без схем + существующие версии.
   *  POST-телом: длинные кириллические выборки не влезают в URL (414). */
  async coverageExport(pairs: string[]): Promise<Blob> {
    const { data, error } = await client.POST('/competencies/schemas/coverage/export', {
      body: { pairs },
      parseAs: 'blob',
    })
    if (error) raise(error, '/competencies/schemas/coverage/export')
    return data as Blob
  },
  /** Выгрузка версии схемы в формате импорта (приёмка 12.11): пункты + нормы +
   *  допустимые значения + инструкция; повторный импорт без правок = «без изменений». */
  async schemaExport(matrixId: number): Promise<Blob> {
    const { data, error } = await client.GET('/competencies/schemas/{matrix_id}/export', {
      params: { path: { matrix_id: matrixId } },
      parseAs: 'blob',
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/export')
    return data as Blob
  },
  async activateSchema(matrixId: number): Promise<{ id: number; status: string; version: number; former_active_deprecated?: boolean }> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/activate', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/activate')
    return data as never
  },
  /** Чек-лист готовности версии + реестр ответственных (change 4) + кого затронет
   *  правка (открытые сессии версии) и кого можно назначить (кандидаты по типам). */
  async schemaReadiness(matrixId: number): Promise<{
    checks: Record<'items_imported' | 'norms_filled' | 'assessors_assigned'
      | 'no_fired_assessors', boolean>
    ready: boolean
    types: string[]
    assessors: Record<string, { employee_id: number; name: string; email: string
      active: boolean; needs_replacement: boolean
      /** активен, но роль учётной записи не позволяет оценивать тип */
      no_right?: boolean
      /** открытые сессии, где он действует без права роли и без решения (change
       *  competency-assessor-exception): ссылки на блок сессии сотрудника */
      awaiting_decision?: { session_id: number; employee_id: number
        employee_name: string | null }[]
      /** можно убрать из реестра: он не последний способный, чью оценку ждут открытые
       *  сессии версии; stuck_sessions — сколько таких сессий ждут */
      removable: boolean; stuck_sessions: number
      /** нетронутые стороны на повторном подтверждении после его исключения —
       *  строке доступно «Вернуть подтверждения · N» */
      restorable?: number }[]>
    /** реестр требует внимания — подсветка строк; null — порядка достаточно */
    attention?: RegistryAttention | null
    /** открытые задания скоупа пары — их требование перейдёт на эту версию */
    unfinished_assignments: number
    /** открытые сессии версии с действующим стороны этого типа — правка реестра затрагивает их */
    open_sessions: { session_id: number; employee_id: number; employee_name: string | null
      acting_employee_id: number | null; acting_name: string | null; at_risk: boolean
      /** сторона ждёт решения администратора (change competency-assessor-exception) */
      awaiting_decision: boolean }[]
    /** способные и не входящие в реестр типа — только они предлагаются к назначению;
     *  кадровые поля — фильтры выбора в диалоге (сужают список на месте) */
    candidates: Record<string, { employee_id: number; full_name: string
      position: string; team: string; department: string; role: string }[]>
  }> {
    const { data, error } = await client.GET('/competencies/schemas/{matrix_id}/readiness', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/readiness')
    return data as never
  },
  async markSchemaReady(matrixId: number): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/ready', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/ready')
    return data as never
  },
  async archiveSchema(matrixId: number): Promise<{ id: number; status: string }> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/archive', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/archive')
    return data as never
  },
  async setSchemaVisibility(matrixId: number, isVisible: boolean): Promise<{ id: number; is_visible: boolean }> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/visibility', {
      params: { path: { matrix_id: matrixId } },
      body: { is_visible: isVisible } as never,
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/visibility')
    return data as never
  },
  /** Назначить ответственных; restorable — у кого из добавленных есть нетронутые
   *  стороны на повторном подтверждении (интерфейс предлагает вернуть «как было»). */
  async assignAssessors(matrixId: number, typeCode: string,
                        employeeIds: number[]): Promise<{ added: number
    restorable: { employee_id: number; count: number }[] } & RegistryEffects> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/assessors', {
      params: { path: { matrix_id: matrixId } },
      body: { type_code: typeCode, employee_ids: employeeIds } as never,
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/assessors')
    return data as never
  },
  /** Заменить ответственных типа новым списком одним действием: added/removed —
   *  id; тот же список — без изменений; restorable — как у назначения. */
  async replaceAssessors(matrixId: number, typeCode: string,
                         employeeIds: number[]): Promise<{ added: number[]; removed: number[]
                           restorable: { employee_id: number; count: number }[] } & RegistryEffects> {
    const { data, error } = await client.PUT('/competencies/schemas/{matrix_id}/assessors/{type_code}', {
      params: { path: { matrix_id: matrixId, type_code: typeCode } },
      body: { employee_ids: employeeIds } as never,
    })
    if (error) raise(error, 'PUT /competencies/schemas/{matrix_id}/assessors/{type_code}')
    return data as never
  },
  async removeAssessor(matrixId: number, typeCode: string,
                       employeeId: number): Promise<{ removed: boolean } & RegistryEffects> {
    const { data, error } = await client.DELETE('/competencies/schemas/{matrix_id}/assessors/{type_code}/{employee_id}', {
      params: { path: { matrix_id: matrixId, type_code: typeCode, employee_id: employeeId } },
    })
    if (error) raise(error, 'DELETE assessors')
    return data as never
  },
  /** Превью воздействия снятия или возврата ответственного (design реш. 3): его
   *  открытые задания, подтверждённые им стороны, возвращаемые и невозвращаемые,
   *  способные остаться, признак «некому». */
  async assessorImpact(matrixId: number, employeeId: number,
                       typeCode?: string): Promise<AssessorImpact> {
    const { data, error } = await client.GET('/competencies/schemas/{matrix_id}/assessors/impact', {
      params: { path: { matrix_id: matrixId },
        query: { employee_id: employeeId, ...(typeCode ? { type_code: typeCode } : {}) } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/assessors/impact')
    return data as never
  },
  /** Вернуть ответственному прежние подтверждения: только стороны, которые с момента
   *  исключения никто не менял; изменённые и подтверждённые преемником остаются за ним. */
  async restoreConfirmations(matrixId: number, typeCode: string, employeeId: number): Promise<{
    restored: ImpactRef[]; not_restored: RestoreRef[] }> {
    const { data, error } = await client.POST(
      '/competencies/schemas/{matrix_id}/assessors/{type_code}/{employee_id}/restore-confirmations',
      { params: { path: { matrix_id: matrixId, type_code: typeCode, employee_id: employeeId } } })
    if (error) raise(error, 'POST restore-confirmations')
    return data as never
  },
  /** Перенос с предыдущей версии — только способных; skipped_no_right — сколько
   *  пропущено без права роли (change capability-before-list). */
  async copyAssessors(matrixId: number,
                      fromMatrixId: number): Promise<{ copied: number; already: number; source_total: number
                        skipped_no_right: number }> {
    const { data, error } = await client.POST('/competencies/schemas/{matrix_id}/assessors/copy', {
      params: { path: { matrix_id: matrixId } },
      body: { from_matrix_id: fromMatrixId } as never,
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/assessors/copy')
    return data as never
  },
  async deleteSchemaDraft(matrixId: number): Promise<{ ok: boolean }> {
    const { data, error } = await client.DELETE('/competencies/schemas/{matrix_id}', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, 'DELETE /competencies/schemas/{matrix_id}')
    return data as never
  },
  /** Демо-разметка черновика (форма radar_data), детерминированная, не сохраняется. */
  async schemaDemo(matrixId: number): Promise<RadarData & { demo_grade: string }> {
    const { data, error } = await client.GET('/competencies/schemas/{matrix_id}/demo', {
      params: { path: { matrix_id: matrixId } },
    })
    if (error) raise(error, '/competencies/schemas/{matrix_id}/demo')
    return data as never
  },
  /** Реестр типов компетенций: вкладки профиля и селекторы строятся по нему. */
  async types(): Promise<CompetencyTypeRow[]> {
    const { data, error } = await client.GET('/competencies/types')
    if (error) raise(error, '/competencies/types')
    return data as never
  },
  /** Предпросмотр импорта схемы: дифф по парам (тип, роль) против активных версий;
   *  файл, совпадающий с активными версиями, — {identical: true} без batch_id. */
  async previewSchemaImport(file: File): Promise<SchemaPreview> {
    return importsApi.preview('competency-schema', file, {}) as Promise<SchemaPreview>
  },
  /** Применить предпросмотренный импорт схемы (черновики изменившихся пар). */
  async applySchemaImport(batchId: number): Promise<Record<string, unknown>> {
    return importsApi.apply(batchId)
  },
  /** неготовый черновик схемы (ошибки строк) убрать: файл не принят целиком */
  async discardSchemaImport(batchId: number): Promise<void> { return importsApi.remove(batchId) },
}

/** Управление реестром типов — админка (ROLE_U_COMPETENCY_MATRIX). */
export const competencyTypesApi = {
  async all(): Promise<CompetencyTypeAllRow[]> {
    const { data, error } = await client.GET('/competencies/types/all')
    if (error) raise(error, '/competencies/types/all')
    return data as never
  },
  async create(body: { code: string; title: string; order_no: number }): Promise<CompetencyTypeRow> {
    const { data, error } = await client.POST('/competencies/types', { body })
    if (error) raise(error, 'POST /competencies/types')
    return data as never
  },
  async patch(code: string, body: { title?: string; order_no?: number; is_active?: boolean }): Promise<CompetencyTypeAllRow> {
    const { data, error } = await client.PATCH('/competencies/types/{code}', {
      params: { path: { code } }, body,
    })
    if (error) raise(error, 'PATCH /competencies/types/{code}')
    return data as never
  },
}

// ---- универсальный справочник значений (change competency-dictionaries) -------

export type DictionaryRow = {
  slug: string; title: string; description: string; items_count: number
  /** справочник зарегистрирован в коде константой: слаг/слаг значений менять нельзя */
  code_managed: boolean
  /** значения справочника имеют категорию (выбор из родительского справочника) */
  has_categories: boolean
  /** слаг родительского справочника (источник категорий), null — категорий нет */
  parent_slug: string | null
}
export type DictionaryItemRow = {
  id: number; slug: string; value: string; title: string; order_no: number; category: string
}
/** предпросмотр импорта справочников: апсерт — новые справочники, значения, правки */
export type DictDiffSheet = {
  added: { value: string; slug: string; title: string; order_no: number | null; category: string }[]
  edited: { value: string; title?: string; order_no?: number }[]
  /** true — листа ещё нет в системе: импорт создаст справочник целиком */
  new?: boolean
}

/** Чтение справочников — всем аутентифицированным; запись за ROLE_U_COMPETENCY_MATRIX. */
export const dictionariesApi = {
  async list(): Promise<DictionaryRow[]> {
    const { data, error } = await client.GET('/dictionaries')
    if (error) raise(error, '/dictionaries')
    return data as never
  },
  async items(slug: string): Promise<DictionaryItemRow[]> {
    const { data, error } = await client.GET('/dictionaries/{slug}/items', {
      params: { path: { slug } },
    })
    if (error) raise(error, '/dictionaries/{slug}/items')
    return data as never
  },
  async createDictionary(body: { slug: string; title: string; description: string }): Promise<{ slug: string; title: string }> {
    const { data, error } = await client.POST('/dictionaries', { body })
    if (error) raise(error, 'POST /dictionaries')
    return data as never
  },
  /** Смена слага справочника — только не для код-зарегистрированных (гвард useAppConfirm на вызывающей стороне). */
  async patchDictionary(slug: string, body: { title?: string; description?: string; slug?: string }): Promise<{ slug: string; title: string }> {
    const { data, error } = await client.PATCH('/dictionaries/{slug}', {
      params: { path: { slug } }, body,
    })
    if (error) raise(error, 'PATCH /dictionaries/{slug}')
    return data as never
  },
  async createItem(slug: string, body: { value: string; title: string; category: string; slug: string; order_no?: number | null }): Promise<DictionaryItemRow> {
    const { data, error } = await client.POST('/dictionaries/{slug}/items', {
      params: { path: { slug } }, body,
    })
    if (error) raise(error, 'POST /dictionaries/{slug}/items')
    return data as never
  },
  /** Смена слага значения — только не для код-зарегистрированных справочников (гвард на вызывающей стороне). */
  async patchItem(slug: string, itemId: number, body: { title?: string; order_no?: number; slug?: string; category?: string }): Promise<DictionaryItemRow> {
    const { data, error } = await client.PATCH('/dictionaries/{slug}/items/{item_id}', {
      params: { path: { slug, item_id: itemId } }, body,
    })
    if (error) raise(error, 'PATCH /dictionaries/{slug}/items/{item_id}')
    return data as never
  },
  /** Выгрузка словарей XLSX: все справочники или один по слагу (источник диффа). */
  async export(slug?: string): Promise<Blob> {
    const { data, error } = await client.GET('/admin/dictionaries/export', {
      params: { query: (slug ? { slug } : {}) as never },
      parseAs: 'blob',
    })
    if (error) raise(error, '/admin/dictionaries/export')
    return data as Blob
  },
  /** Предпросмотр диффа словарей: новые значения + правки тайтла/порядка. */
  async importPreview(file: File): Promise<{ sheets: Record<string, DictDiffSheet>; no_changes: boolean }> {
    const fd = new FormData()
    fd.append('file', file)
    const { data, error } = await client.POST('/admin/dictionaries/import/preview', {
      body: fd as never,
    })
    if (error) raise(error, '/admin/dictionaries/import/preview')
    return data as never
  },
  /** Применение апсерта того же файла (stateless-повтор preview). */
  async importApply(file: File): Promise<{ added: number; edited: number; created: number }> {
    const fd = new FormData()
    fd.append('file', file)
    const { data, error } = await client.POST('/admin/dictionaries/import/apply', {
      body: fd as never,
    })
    if (error) raise(error, '/admin/dictionaries/import/apply')
    return data as never
  },
}

export const calibrationApi = {
  /** Одна таблица черновиков и сессий (К.2): фильтр по статусу, цикл, поиск,
   *  серверная сортировка/пагинация; порядок по умолчанию — внимания (Т12: открытое
   *  раньше, справа налево по статусу); facets — счётчики статусов сервером под
   *  остальными фильтрами (Т9), counts — числа состояния; state — рабочий список */
  async sessions(params: { status?: string; cycle_id?: number; q?: string;
                           host_user_id?: number; date?: string; state?: AttentionState;
                           page?: number; page_size?: number } & SortQuery = {}):
    Promise<CalibPage> {
    const { data, error } = await client.GET('/calibration/sessions', {
      params: { query: params },
    })
    if (error) raise(error, '/calibration/sessions')
    return data
  },

  /** Типы анкет для MultiSelect бакета ({id,title}, активные): записи реестра
   *  несут id, но операции /competencies/types* в схеме не типизированы — один
   *  разбор на границе. */
  async typeOptions(): Promise<CalibTypeOption[]> {
    const { data, error } = await client.GET('/competencies/types/all')
    if (error) raise(error, '/competencies/types/all')
    return ((data ?? []) as { id?: number; title?: string; is_active?: boolean }[])
      .filter((t) => typeof t.id === 'number' && t.is_active !== false)
      .map((t) => ({ id: t.id as number, title: t.title ?? String(t.id) }))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'))
  },

  // --- черновик-мастер -------------------------------------------------------------

  /** Каталог участников мастера ({user_id, full_name}): право
   *  ROLE_C_CALIBRATION — единственный источник ведущих и добавления участников
   *  (Ф2: adminApi.users недоступен держателям без ROLE_R_USERS, под ними
   *  селект «Ведущий» и окно добавления были пустые). */
  async participantsCatalog(): Promise<CalibUser[]> {
    const { data, error } = await client.GET('/calibration/participants-catalog')
    if (error) raise(error, '/calibration/participants-catalog')
    return (data ?? []).map((u) => ({ id: u.user_id, full_name: u.full_name }))
  },

  /** Создать черновик с предложением состава по зонам цикла. */
  async createDraft(cycleId: number): Promise<CalibDraftSaved> {
    const { data, error } = await client.POST('/calibration/drafts', {
      body: { cycle_id: cycleId },
    })
    if (error) raise(error, 'POST /calibration/drafts')
    return data
  },
  async draft(id: number | string): Promise<CalibDraft> {
    const { data, error } = await client.GET('/calibration/drafts/{draft_id}', {
      params: { path: { draft_id: Number(id) } },
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}')
    return data
  },
  /** Автосохранение: бакеты, исключения, подтверждённый этап (К.1). Отказ
   *  валидации — 422 списком «поле — причина» (Ф1), показывает глобальный канал. */
  async patchDraft(id: number | string, body: CalibDraftPatch): Promise<CalibDraftSaved> {
    const { data, error } = await client.PATCH('/calibration/drafts/{draft_id}', {
      params: { path: { draft_id: Number(id) } }, body,
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}')
    return data
  },
  /** Пересобрать предложение: ручные правки сбрасываются (с подтверждением). */
  async recomputeDraft(id: number | string): Promise<CalibDraftSaved> {
    const { data, error } = await client.POST('/calibration/drafts/{draft_id}/recompute', {
      params: { path: { draft_id: Number(id) } },
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}/recompute')
    return data
  },
  async deleteDraft(id: number | string): Promise<CalibOk> {
    const { data, error } = await client.DELETE('/calibration/drafts/{draft_id}', {
      params: { path: { draft_id: Number(id) } },
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}')
    return data
  },
  /** Состав черновика страницами с сервера (долг 2): фильтры и сортировка —
   *  параметры запроса; facets — числа плашек бакетов под остальными фильтрами (Т9). */
  async draftEmployees(id: number | string,
                       params: { q?: string; bucket?: string; zone?: string; grade?: string;
                                 emp_ids?: string; page?: number; page_size?: number;
                                 sort_by?: string; sort_order?: 'asc' | 'desc' } = {}):
    Promise<{ items: { employee_id: number; name: string; grade: string; zone: string;
                       bucket_key: string; bucket_title: string }[]; total: number;
              facets: Record<string, number> }> {
    const { data, error } = await client.GET('/calibration/drafts/{draft_id}/employees', {
      params: { path: { draft_id: Number(id) }, query: params as never },
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}/employees')
    return data
  },
  /** Запуск: гард проверки, блокеры — 409 (причины показывает глобальный канал). */
  async launchDraft(id: number | string): Promise<CalibLaunch> {
    const { data, error } = await client.POST('/calibration/drafts/{draft_id}/launch', {
      params: { path: { draft_id: Number(id) } },
    })
    if (error) raise(error, '/calibration/drafts/{draft_id}/launch')
    return data
  },

  // --- карточка сессии -------------------------------------------------------------

  /** Карточка сессии. Очередь — серверной пагинацией (долг 2): page/page_size +
   *  фильтры (q, my_vote, unfixed) и сортировка; items_total — число под фильтрами.
   *  Без page_size — все пункты (scheduled-состав и старые вызовы). */
  async detail(id: number | string,
               params: { page?: number; page_size?: number; q?: string;
                         my_vote?: string; unfixed?: boolean;
                         sort_by?: string; sort_order?: 'asc' | 'desc' } = {}):
    Promise<CalibSessionDetail> {
    const { data, error } = await client.GET('/calibration/sessions/{session_id}', {
      params: { path: { session_id: Number(id) }, query: params as never },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}')
    return data
  },
  async pack(sessionId: number | string, employeeId: number): Promise<CalibPack> {
    const { data, error } = await client.GET('/calibration/sessions/{session_id}/pack/{employee_id}', {
      params: { path: { session_id: Number(sessionId), employee_id: employeeId } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/pack/{employee_id}')
    return data
  },
  async vote(sessionId: number | string, body: { item_id: number; letter: string; comment?: string }): Promise<CalibOk> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/vote', {
      params: { path: { session_id: Number(sessionId) } }, body: { comment: '', ...body },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/vote')
    return data
  },
  async reveal(sessionId: number | string, itemId: number): Promise<CalibRevealOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/reveal', {
      params: { path: { session_id: Number(sessionId) }, query: { item_id: itemId } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/reveal')
    return data
  },
  async revote(sessionId: number | string, body: { item_id: number; letter: string; comment: string }): Promise<CalibRevoteOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/revote', {
      params: { path: { session_id: Number(sessionId) } }, body,
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/revote')
    return data
  },
  /** Предложение финала ведущим (буква, флаг, комментарий). */
  async finalizeItem(sessionId: number | string, body: { item_id: number; final_letter: string; borderline_flag?: string | null; comment?: string }): Promise<CalibOk> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/finalize-item', {
      params: { path: { session_id: Number(sessionId) } }, body: { comment: '', ...body },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/finalize-item')
    return data
  },
  /** Фиксация итоговой оценки: line-руководитель или ROLE_U_CALIBRATION_FINAL. */
  async fixItem(sessionId: number | string, itemId: number,
                body: { letter?: string | null; borderline_flag?: string | null; comment?: string })
    : Promise<CalibFixOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/items/{item_id}/fix', {
      params: { path: { session_id: Number(sessionId), item_id: itemId } },
      body: { comment: '', ...body },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/items/{item_id}/fix')
    return data
  },
  /** Правка зафиксированного: причина обязательна (сервер 422 без неё). */
  async correctItem(sessionId: number | string, itemId: number,
                    body: { letter?: string | null; borderline_flag?: string | null; comment: string })
    : Promise<CalibOk> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/items/{item_id}/correct', {
      params: { path: { session_id: Number(sessionId), item_id: itemId } }, body,
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/items/{item_id}/correct')
    return data
  },
  /** Отметить пункт просмотренным — прогресс «просмотрено N из M». */
  async markViewed(sessionId: number | string, itemId: number): Promise<CalibOk> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/items/{item_id}/viewed', {
      params: { path: { session_id: Number(sessionId), item_id: itemId } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/items/{item_id}/viewed')
    return data
  },
  async progress(sessionId: number | string): Promise<CalibProgress> {
    const { data, error } = await client.GET('/calibration/sessions/{session_id}/progress', {
      params: { path: { session_id: Number(sessionId) } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/progress')
    return data
  },
  /** Результаты: все голоса с именами и историей, фиксации — ведущему/праву. */
  async results(sessionId: number | string): Promise<CalibResults> {
    const { data, error } = await client.GET('/calibration/sessions/{session_id}/results', {
      params: { path: { session_id: Number(sessionId) } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/results')
    return data
  },
  /** «Завершить обсуждение»: сессия переходит в «Итоги», лидеры фиксируют. */
  async endDiscussion(sessionId: number | string): Promise<CalibStatusOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/end-discussion', {
      params: { path: { session_id: Number(sessionId) } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/end-discussion')
    return data
  },
  async transferHost(sessionId: number | string, newHostUserId: number): Promise<CalibTransferOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/transfer-host', {
      params: { path: { session_id: Number(sessionId) }, query: { new_host_user_id: newHostUserId } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/transfer-host')
    return data
  },
  /** «Завершить» — тот же переход complete, что и последней фиксацией (гард
   *  «все финалы зафиксированы»; отказ — 409 с причинами). Причина обязательна
   *  (Ф6, ReasonDialog): 422 без неё. */
  async close(sessionId: number | string,
              body: { reason: string; comment?: string }): Promise<CalibCloseOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/close', {
      params: { path: { session_id: Number(sessionId) } },
      body: { comment: '', ...body },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/close')
    return data
  },
  /** Отменить сессию — причина обязательна (Ф6, ReasonDialog): 422 без неё. */
  async cancel(sessionId: number | string,
               body: { reason: string; comment?: string }): Promise<CalibStatusOut> {
    const { data, error } = await client.POST('/calibration/sessions/{session_id}/cancel', {
      params: { path: { session_id: Number(sessionId) } },
      body: { comment: '', ...body },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/cancel')
    return data
  },
  async analytics(sessionId: number | string): Promise<CalibAnalytics> {
    const { data, error } = await client.GET('/calibration/sessions/{session_id}/analytics', {
      params: { path: { session_id: Number(sessionId) } },
    })
    if (error) raise(error, '/calibration/sessions/{session_id}/analytics')
    return data
  },
  async aiExport(cycleId: number, group?: string): Promise<Blob> {
    const { data, error } = await client.POST('/calibration/ai/export', {
      params: { query: { cycle_id: cycleId, group } as never },
      parseAs: 'blob',
    })
    if (error) raise(error, '/calibration/ai/export')
    return data as Blob
  },
  async aiImport(file: File, provider = 'file', model = 'manual'): Promise<Record<string, unknown>> {
    const fd = new FormData()
    fd.append('file', file)
    const { data, error } = await client.POST('/calibration/ai/import', {
      params: { query: { provider, model } },
      body: fd as never,
    })
    if (error) raise(error, '/calibration/ai/import')
    return data as Record<string, unknown>
  },
  /** Пустой шаблон ответов AI (К11): та же книга, что AI-пакет, на вымышленных сотрудниках. */
  async aiTemplate(): Promise<Blob> {
    const { data, error } = await client.GET('/calibration/ai/template', { parseAs: 'blob' })
    if (error) raise(error, '/calibration/ai/template')
    return data as Blob
  },
}

export const decisionsApi = {
  async list(cycleId: number): Promise<Record<string, unknown>[]> {
    const { data, error } = await client.GET('/decisions', {
      params: { query: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/decisions')
    return data as Record<string, unknown>[]
  },
  async create(cycleId: number, body: Record<string, unknown>): Promise<{ id: number }> {
    const { data, error } = await client.POST('/decisions', {
      params: { query: { cycle_id: cycleId } }, body: body as never,
    })
    if (error) raise(error, 'POST /decisions')
    return data as never
  },
  async patch(decisionId: number, body: Record<string, unknown>): Promise<{ id: number; warnings: string[] }> {
    const { data, error } = await client.PATCH('/decisions/{decision_id}', {
      params: { path: { decision_id: decisionId } }, body: body as never,
    })
    if (error) raise(error, '/decisions/{decision_id}')
    return data as never
  },
  async budget(cycleId: number): Promise<Record<string, unknown>> {
    const { data, error } = await client.GET('/decisions/budget', {
      params: { query: { cycle_id: cycleId } },
    })
    if (error) raise(error, '/decisions/budget')
    return data as Record<string, unknown>
  },
  async listNominations(status?: string): Promise<Nomination[]> {
    const { data, error } = await client.GET('/decisions/nominations', {
      params: { query: { status } as never },
    })
    if (error) raise(error, '/decisions/nominations')
    return data as Nomination[]
  },
  async createNomination(body: { employee_id: number; rationale: string; proposed_pct?: number | null; proposed_salary?: number | null; target_grade?: string | null }): Promise<{ id: number; warnings: string[] }> {
    const { data, error } = await client.POST('/decisions/nominations', { body })
    if (error) raise(error, 'POST /decisions/nominations')
    return data as never
  },
  async patchNomination(id: number, body: { status: string; reason: string; comment: string }): Promise<{ id: number; status: string }> {
    const { data, error } = await client.PATCH('/decisions/nominations/{nomination_id}', {
      params: { path: { nomination_id: id } }, body,
    })
    if (error) raise(error, '/decisions/nominations/{nomination_id}')
    return data as never
  },
  async exportDecisions(cycleId: number): Promise<Blob> {
    const { data, error } = await client.GET('/exports/decisions', {
      params: { query: { cycle_id: cycleId } }, parseAs: 'blob',
    })
    if (error) raise(error, '/exports/decisions')
    return data as Blob
  },
  async exportNominations(cycleId?: number): Promise<Blob> {
    const { data, error } = await client.GET('/exports/nominations', {
      params: { query: { cycle_id: cycleId } as never }, parseAs: 'blob',
    })
    if (error) raise(error, '/exports/nominations')
    return data as Blob
  },
}

export const adminApi = {
  async users(): Promise<AdminUserRow[]> {
    const { data, error } = await client.GET('/admin/users')
    if (error) raise(error, '/admin/users')
    return data as AdminUserRow[]
  },
  async ensureUser(email: string, role: string, fullName = ''): Promise<{ id: number; email: string; role: string }> {
    const { data, error } = await client.POST('/admin/users/by-email', {
      params: { query: { email, role, full_name: fullName } },
    })
    if (error) raise(error, '/admin/users/by-email')
    return data as never
  },
  async patchUser(userId: number, body: { role?: string; is_active?: boolean; full_name?: string })
    : Promise<{ ok: boolean; leftovers: UserImpactLeftover[] }> {
    const { data, error } = await client.PATCH('/admin/users/{user_id}', {
      params: { path: { user_id: userId } }, body,
    })
    if (error) raise(error, '/admin/users/{user_id}')
    return data as never
  },
  /** предпросмотр смены роли/блокировки (change access-rights-matrix): не заданный
   *  параметр — «не меняется». Путь ещё без openapi-схемы (бэк собирается параллельно)
   *  — shortcut: каст снять после экспорта openapi с impact (gen-api-types подтянет) */
  async userImpact(userId: number, params: { role?: string; is_active?: boolean } = {}): Promise<UserImpact> {
    const loose = client as unknown as {
      GET(path: string, init: { params: { path: { user_id: number }; query: Record<string, unknown> } }):
        Promise<{ data?: unknown; error?: object }>
    }
    const { data, error } = await loose.GET('/admin/users/{user_id}/impact', {
      params: { path: { user_id: userId }, query: params as Record<string, unknown> },
    })
    if (error) raise(error, '/admin/users/{user_id}/impact')
    return data as UserImpact
  },
  async settings(): Promise<Record<string, unknown>> {
    const { data, error } = await client.GET('/admin/settings')
    if (error) raise(error, '/admin/settings')
    return data as Record<string, unknown>
  },
  async putSettings(values: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { data, error } = await client.PUT('/admin/settings', { body: { values } as never })
    if (error) raise(error, 'PUT /admin/settings')
    return data as Record<string, unknown>
  },
  async permissionsCatalog(): Promise<PermissionsCatalog> {
    const { data, error } = await client.GET('/admin/permissions')
    if (error) raise(error, '/admin/permissions')
    return data as PermissionsCatalog
  },
  /** список ролей для вкладки «Роли» (change access-role-cards): состав считает
   *  сервер effective_codes — тот же источник, что матрица и /auth/me */
  async roles(): Promise<RolesOverview> {
    const { data, error } = await client.GET('/admin/roles')
    if (error) raise(error, '/admin/roles')
    return data as RolesOverview
  },
  /** карточка роли: что собралось под ролью (order:54) — права словами,
   *  пересечения ролей из реестра правил */
  async roleComposition(code: string): Promise<RoleComposition> {
    const { data, error } = await client.GET('/admin/roles/{role_code}/composition', {
      params: { path: { role_code: code } },
    })
    if (error) raise(error, '/admin/roles/{role_code}/composition')
    return data as never
  },
  async activity(params: { user_email?: string; section?: string; type?: string; q?: string;
                           page?: number; page_size?: number
                           sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<ActivityPage> {
    const { data, error } = await client.GET('/admin/activity', {
      params: { query: params as never },
    })
    if (error) raise(error, '/admin/activity')
    return data as ActivityPage
  },
  async audit(params: { entity?: string; action?: string; q?: string; import_batch_id?: number
                        page?: number; page_size?: number
                        sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<AuditPage> {
    const { data, error } = await client.GET('/admin/audit', {
      params: { query: params as never },
    })
    if (error) raise(error, '/admin/audit')
    return data as AuditPage
  },
}

/** Сессия входа с устройства (change auth-sessions-admin): строка раздела
 *  «Сессии и устройства»; IP и User-Agent показываются только здесь. */
export type UserSessionRow = {
  id: number
  user_id: number
  user_name: string
  user_email: string
  /** карточка сотрудника для ссылки; нет профиля (чистая учётка) — null */
  employee_id: number | null
  device: string
  browser: string
  os: string
  ip: string
  started_at: string
  last_activity_at: string
  status: 'active' | 'revoked'
  revoked_at: string | null
  revoked_by: string | null
  revoke_reason: string
  revoke_comment: string
}

export type UserSessionsPage = { items: UserSessionRow[]; total: number }

/** Причина завершения (Ф6): пресет из справочника session-revoke-reason + комментарий */
export type SessionRevoke = { reason: string; comment: string }

/** Админ-раздел «Сессии и устройства» (приказ 22.12, order:70–72): реестр входов
 *  с устройств и завершение сессий (разлогин — настоящий: следующий запрос
 *  завершённой сессии отвечает 401). Самому пользователю раздел не показывается. */
export const userSessionsApi = {
  async list(params: { status?: string; device?: string; q?: string
                       page?: number; page_size?: number
                       sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<UserSessionsPage> {
    const { data, error } = await client.GET('/auth/sessions', {
      params: { query: params as never },
    })
    if (error) raise(error, '/auth/sessions')
    return data as never
  },
  async revoke(sessionId: number, body: SessionRevoke): Promise<{ ok: boolean }> {
    const { data, error } = await client.POST('/auth/sessions/{session_id}/revoke', {
      params: { path: { session_id: sessionId } }, body,
    })
    if (error) raise(error, '/auth/sessions/{session_id}/revoke')
    return data as never
  },
  async revokeUser(userId: number, body: SessionRevoke): Promise<{ revoked: number }> {
    const { data, error } = await client.POST('/auth/sessions/users/{user_id}/revoke', {
      params: { path: { user_id: userId } }, body,
    })
    if (error) raise(error, '/auth/sessions/users/{user_id}/revoke')
    return data as never
  },
}

/** Каталоги стейт-машин и журнал переходов (change entity-state-transitions-journal):
 *  каталог — любому аутентифицированному, журнал — ROLE_R_AUDIT. */
export const statesApi = {
  async catalog(): Promise<StateMachinesCatalog> {
    const { data, error } = await client.GET('/admin/state-machines')
    if (error) raise(error, '/admin/state-machines')
    return data as StateMachinesCatalog
  },
  async transitions(params: StateTransitionFilter = {}): Promise<StateTransitionPage> {
    const { data, error } = await client.GET('/admin/state-transitions', {
      params: { query: params as never },
    })
    if (error) raise(error, '/admin/state-transitions')
    return data as StateTransitionPage
  },
}

export type NotificationItem = {
  id: number
  event: string
  title: string
  body: string
  url: string | null
  is_read: boolean
  created_at: string | null
}

export type NotificationsPage = {
  items: NotificationItem[]
  total: number
  /** непрочитанные по ВСЕМ уведомлениям пользователя — не зависит от фильтров */
  unread_total: number
  /** варианты фильтра вида «код: число» под текущим поиском */
  events: Record<string, number>
  /** названия видов из каталога «код: название» */
  kinds: Record<string, string>
}

/** фильтры листа своих уведомлений (openspec: notifications-journal-table) */
export type NotificationsFilter = {
  unread?: boolean
  event?: string
  /** подстрока названия или текста */
  q?: string
  page?: number
  page_size?: number
}

export const notificationsApi = {
  async mine(params: NotificationsFilter = {}): Promise<NotificationsPage> {
    const { data, error } = await client.GET('/notifications/mine', {
      params: { query: params as never },
    })
    if (error) raise(error, '/notifications/mine')
    return data as NotificationsPage
  },
  /** registry_attention — число живых версий, где реестр требует внимания (значок
   *  на входе в админку); только пользователям с правом управления матрицами */
  async unreadCount(): Promise<{ count: number; open_assignments: number
    registry_attention?: number }> {
    const { data, error } = await client.GET('/notifications/unread-count')
    if (error) raise(error, '/notifications/unread-count')
    return data as never
  },
  async markRead(id: number): Promise<{ ok: boolean }> {
    const { data, error } = await client.POST('/notifications/{notification_id}/read', {
      params: { path: { notification_id: id } },
    })
    if (error) raise(error, '/notifications/{notification_id}/read')
    return data as never
  },
  async readAll(): Promise<{ ok: boolean }> {
    const { data, error } = await client.POST('/notifications/read-all')
    if (error) raise(error, '/notifications/read-all')
    return data as never
  },
  /** массовая отметка одним запросом; updated — сколько из переданных были непрочитанными
   *  (только свои: чужие сервер молча пропускает) */
  async read(ids: number[]): Promise<{ updated: number }> {
    const { data, error } = await client.POST('/notifications/read', { body: { ids } })
    if (error) raise(error, '/notifications/read')
    return data as never
  },
}

/** импорт как quality gate (change external-hr-events, Доработка 20.12): загрузка
 *  создаёт черновик (файл схем, совпадающий с активной версией, — нет: ответ
 *  «менять нечего» без batch_id, приказ 22.12); применение — только готового
 *  черновика, с барьером; параметры (месяц, деактивация отсутствующих) — при apply.
 *  force удалён: дубль активной версии не заводится */
export type ImportApplyParams = { month?: string; deactivate_missing?: boolean }

export const importsApi = {
  /** пакеты — рабочий список (Т12): state=open — незавершённые (черновик, ошибка, истёк),
   *  по умолчанию его просит клиент; без state — все; порядок внимания задаёт сервер */
  async list(type?: string | null, status?: string | null, state?: AttentionState):
    Promise<{ items: ImportBatchRow[]; counts: StateCounts }> {
    const { data, error } = await client.GET('/imports', {
      params: { query: { type: type || undefined, status: status || undefined, state } as never },
    })
    if (error) raise(error, '/imports')
    return data as never
  },
  /** пакет по id — повторное чтение черновика: проверка, последствия, распознанные строки */
  async get(batchId: number): Promise<ImportDraft> {
    const { data, error } = await client.GET('/imports/{batch_id}', {
      params: { path: { batch_id: batchId } },
    })
    if (error) raise(error, '/imports/{batch_id}')
    return data as ImportDraft
  },
  /** загрузка файла: черновик создаётся, когда файл разобран и есть что менять;
   *  неразобранный — 422 с причиной (пакета нет); replace_of — этим файлом
   *  заменяется черновик. Исключение (приказ 22.12): файл схем, совпадающий с
   *  активными версиями всех пар, — черновика нет, ответ {identical: true} без
   *  batch_id. Форма ответа зависит от типа пакета (схемы — дифф пар), открытый
   *  черновик читается get() */
  async preview(importType: string, file: File, params: { month?: string; replace_of?: number } = {}): Promise<Record<string, unknown> & { batch_id?: number }> {
    const fd = new FormData()
    fd.append('file', file)
    const { data, error } = await client.POST('/imports/{import_type}/preview', {
      params: { path: { import_type: importType }, query: params as never },
      body: fd as never,
    })
    if (error) raise(error, '/imports/{import_type}/preview')
    return data as Record<string, unknown> & { batch_id: number }
  },
  async apply(batchId: number, params: ImportApplyParams = {}): Promise<Record<string, unknown>> {
    const { data, error } = await client.POST('/imports/{batch_id}/apply', {
      params: { path: { batch_id: batchId }, query: params as never },
    })
    if (error) raise(error, '/imports/{batch_id}/apply')
    return data as Record<string, unknown>
  },
  /** удалить черновик (автор или администратор; применённый — 409) */
  async remove(batchId: number): Promise<void> {
    const { error } = await client.DELETE('/imports/{batch_id}', {
      params: { path: { batch_id: batchId } },
    })
    if (error) raise(error, '/imports/{batch_id}')
  },
  /** xlsx проблемных строк черновика: исходные значения и причина — на каждую ошибку */
  async errorsFile(batchId: number): Promise<Blob> {
    const { data, error } = await client.GET('/imports/{batch_id}/errors', {
      params: { path: { batch_id: batchId } }, parseAs: 'blob',
    })
    if (error) raise(error, '/imports/{batch_id}/errors')
    return data as Blob
  },
  /** шаблон кадровой книги: колонки уровней названы именами уровней схемы оргструктуры;
   *  листы «Как заполнять» и «Справочники» — допустимые значения из системы на момент
   *  скачивания (доработка 20.12) */
  /** filled — «Шаблон с данными»: тот же файл, строки заполнены тем, что уже в системе
   *  (заказчик 21.12: «скачать предзаполненную информацию, чтобы я шаблон уже мог скачать
   *  и посмотреть, как туда ложится эта инфа») */
  async staffTemplate(opts: { filled?: boolean } = {}): Promise<Blob> {
    const { data, error } = await client.GET('/imports/staff/template', {
      params: { query: { ...(opts.filled ? { filled: 1 } : {}) } }, parseAs: 'blob',
    })
    if (error) raise(error, '/imports/staff/template')
    return data as Blob
  },
  /** шаблон справочника АМТ: листы данных файла-справочника + инструкция и значения */
  async amtTemplate(opts: { filled?: boolean } = {}): Promise<Blob> {
    const { data, error } = await client.GET('/imports/amt/template', {
      params: { query: { ...(opts.filled ? { filled: 1 } : {}) } }, parseAs: 'blob',
    })
    if (error) raise(error, '/imports/amt/template')
    return data as Blob
  },
  /** шаблон «Вилки АМТ» — рыночные вилки (шаг 2 справочника АМТ); filled — текущие вилки */
  async amtBandsTemplate(opts: { filled?: boolean } = {}): Promise<Blob> {
    const { data, error } = await client.GET('/imports/amt-bands/template', {
      params: { query: { ...(opts.filled ? { filled: 1 } : {}) } }, parseAs: 'blob',
    })
    if (error) raise(error, '/imports/amt-bands/template')
    return data as Blob
  },
  /** типы импорта (мастер, доработка 20.12): что загружает и меняет каждый,
   *  число черновиков в работе и последний пакет */
  async directions(): Promise<ImportDirection[]> {
    const { data, error } = await client.GET('/imports/directions')
    if (error) raise(error, '/imports/directions')
    return data as ImportDirection[]
  },
  /** настройки ступени «Настройки» — на пакете; confirmed — пользователь подтвердил
   *  настройки и перешёл к обзору последствий */
  async saveSettings(batchId: number, values: Record<string, unknown>, confirmed = true): Promise<ImportDraft> {
    const { data, error } = await client.PATCH('/imports/{batch_id}/settings', {
      params: { path: { batch_id: batchId } },
      body: { values, confirmed } as never,
    })
    if (error) raise(error, '/imports/{batch_id}/settings')
    return data as ImportDraft
  },
  /** перепроверка черновика по сохранённым строкам — после пополнения справочников
   *  из списка ошибок; файл загружать заново не нужно */
  async recheck(batchId: number): Promise<ImportDraft> {
    const { data, error } = await client.POST('/imports/{batch_id}/recheck', {
      params: { path: { batch_id: batchId } },
    })
    if (error) raise(error, '/imports/{batch_id}/recheck')
    return data as ImportDraft
  },
}

// ---- справочники должностей (change position-dictionaries; приказ 21.12): внутренние
// должности, должности АМТ с уровнями; рыночная вилка — сторона АМТ (AmtBandOut, только
// чтение, загружается импортом «Вилки АМТ»), наша ставка с маппингом на АМТ — company-bands ----

export type PositionOut = components['schemas']['PositionOut']
export type AmtCodeOut = components['schemas']['AmtCodeOut']
export type AmtCodeLevelOut = components['schemas']['AmtCodeLevelOut']
export type AmtLevelIn = components['schemas']['AmtLevelIn']
export type AmtLevelPatch = components['schemas']['AmtLevelPatch']
export type AmtBandOut = components['schemas']['AmtBandOut']
export type AmtBandIn = components['schemas']['AmtBandIn']
export type AmtBandPatch = components['schemas']['AmtBandPatch']
/** наша ставка: market — рыночная вилка АМТ по связи (null — маппинга нет); vs_market —
 *  equal | above | below | null; in_use — ставку получают сотрудники пары должность × грейд */
export type CompanyBandOut = components['schemas']['CompanyBandOut']
export type CompanyBandIn = components['schemas']['CompanyBandIn']
export type CompanyBandPatch = components['schemas']['CompanyBandPatch']

export const positionsApi = {
  /** внутренние должности: сколько сотрудников и ставок на каждую опирается */
  async list(): Promise<PositionOut[]> {
    const { data, error } = await client.GET('/staff/positions')
    if (error) raise(error, '/staff/positions')
    return data as PositionOut[]
  },
  async create(name: string): Promise<PositionOut> {
    const { data, error } = await client.POST('/staff/positions', { body: { name } as never })
    if (error) raise(error, '/staff/positions')
    return data as PositionOut
  },
  /** переименование: сотрудники привязаны по id, ставки — по названию (переименовываются) */
  async rename(id: number, name: string): Promise<PositionOut> {
    const { data, error } = await client.PATCH('/staff/positions/{position_id}', {
      params: { path: { position_id: id } }, body: { name } as never,
    })
    if (error) raise(error, '/staff/positions/{position_id}')
    return data as PositionOut
  },
  /** должность в работе (сотрудники, ставки) не удаляется — 409 называет число */
  async remove(id: number): Promise<void> {
    const { error } = await client.DELETE('/staff/positions/{position_id}', {
      params: { path: { position_id: id } },
    })
    if (error) raise(error, '/staff/positions/{position_id}')
  },
  /** наши ставки (вилка + маппинг на АМТ); positionId — ставки должности в её карточке,
   *  amtCode — ставки кода АМТ (карточка должности АМТ, фильтр на сервере — приказ 22.12) */
  async companyBands(positionId?: number, amtCode?: string): Promise<CompanyBandOut[]> {
    const { data, error } = await client.GET('/staff/company-bands', {
      params: { query: { ...(positionId ? { position_id: positionId } : {}),
                        ...(amtCode ? { amt_code: amtCode } : {}) } },
    })
    if (error) raise(error, '/staff/company-bands')
    return data as CompanyBandOut[]
  },
  async createCompanyBand(body: CompanyBandIn): Promise<CompanyBandOut> {
    const { data, error } = await client.POST('/staff/company-bands', { body })
    if (error) raise(error, '/staff/company-bands')
    return data as CompanyBandOut
  },
  async patchCompanyBand(id: number, body: CompanyBandPatch): Promise<CompanyBandOut> {
    const { data, error } = await client.PATCH('/staff/company-bands/{band_id}', {
      params: { path: { band_id: id } }, body,
    })
    if (error) raise(error, '/staff/company-bands/{band_id}')
    return data as CompanyBandOut
  },
  async removeCompanyBand(id: number): Promise<void> {
    const { error } = await client.DELETE('/staff/company-bands/{band_id}', {
      params: { path: { band_id: id } },
    })
    if (error) raise(error, '/staff/company-bands/{band_id}')
  },
}

export const amtApi = {
  async codes(): Promise<AmtCodeOut[]> {
    const { data, error } = await client.GET('/staff/amt/codes')
    if (error) raise(error, '/staff/amt/codes')
    return data as AmtCodeOut[]
  },
  async patchCode(id: number, body: components['schemas']['AmtCodePatch']): Promise<AmtCodeOut> {
    const { data, error } = await client.PATCH('/staff/amt/codes/{code_id}', {
      params: { path: { code_id: id } }, body: body as never,
    })
    if (error) raise(error, '/staff/amt/codes/{code_id}')
    return data as AmtCodeOut
  },
  async qualifications(): Promise<string[]> {
    const { data, error } = await client.GET('/staff/amt/qualifications')
    if (error) raise(error, '/staff/amt/qualifications')
    return data as string[]
  },
  /** рыночные вилки АМТ: загружаются импортом «Вилки АМТ» или правятся вручную
   *  (change amt-manual-edit); amtCode — вилки кода (карточка должности АМТ) */
  async bands(amtCode?: string): Promise<AmtBandOut[]> {
    const { data, error } = await client.GET('/staff/amt/bands', {
      params: { query: { ...(amtCode ? { amt_code: amtCode } : {}) } },
    })
    if (error) raise(error, '/staff/amt/bands')
    return data as AmtBandOut[]
  },

  // ---- уровни должности АМТ и рыночные вилки: ручная правка (change amt-manual-edit) ----
  // ключи (код уровня; уровень и квалификация вилки) задаются при создании — на правке
  // не меняются; занятая запись не удаляется (409 называет число ссылок)

  async createLevel(body: AmtLevelIn): Promise<AmtCodeLevelOut> {
    const { data, error } = await client.POST('/staff/amt/levels', { body })
    if (error) raise(error, '/staff/amt/levels')
    return data as AmtCodeLevelOut
  },
  async patchLevel(id: number, body: AmtLevelPatch): Promise<AmtCodeLevelOut> {
    const { data, error } = await client.PATCH('/staff/amt/levels/{level_id}', {
      params: { path: { level_id: id } }, body,
    })
    if (error) raise(error, '/staff/amt/levels/{level_id}')
    return data as AmtCodeLevelOut
  },
  async removeLevel(id: number): Promise<void> {
    const { error } = await client.DELETE('/staff/amt/levels/{level_id}', {
      params: { path: { level_id: id } },
    })
    if (error) raise(error, '/staff/amt/levels/{level_id}')
  },
  async createBand(body: AmtBandIn): Promise<AmtBandOut> {
    const { data, error } = await client.POST('/staff/amt/bands', { body })
    if (error) raise(error, '/staff/amt/bands')
    return data as AmtBandOut
  },
  async patchBand(id: number, body: AmtBandPatch): Promise<AmtBandOut> {
    const { data, error } = await client.PATCH('/staff/amt/bands/{band_id}', {
      params: { path: { band_id: id } }, body,
    })
    if (error) raise(error, '/staff/amt/bands/{band_id}')
    return data as AmtBandOut
  },
  async removeBand(id: number): Promise<void> {
    const { error } = await client.DELETE('/staff/amt/bands/{band_id}', {
      params: { path: { band_id: id } },
    })
    if (error) raise(error, '/staff/amt/bands/{band_id}')
  },
}

// ---- входящие изменения и внешние кадровые события (change external-hr-events) ----

export type IncomingBatch = components['schemas']['IncomingBatchOut']
export type IncomingCard = components['schemas']['IncomingCardOut']
/** кадровые события с последствиями по местам — предпросмотр пакета, карточка пакета,
 *  превью «Заменить во всех местах»: одна форма на три места */
export type HrEvents = components['schemas']['HrEventsOut']
export type HrEvent = components['schemas']['HrEventOut']
export type HrEffect = components['schemas']['HrEffectOut']
export type HrRef = components['schemas']['EntityRef']
export type HrPlace = components['schemas']['HrPlaceOut']
export type HrDecision = components['schemas']['HrDecisionOut']

export const incomingApi = {
  async list(): Promise<IncomingBatch[]> {
    const { data, error } = await client.GET('/admin/incoming')
    if (error) raise(error, '/admin/incoming')
    return data as IncomingBatch[]
  },
  async card(batchId: number): Promise<IncomingCard> {
    const { data, error } = await client.GET('/admin/incoming/{batch_id}', {
      params: { path: { batch_id: batchId } },
    })
    if (error) raise(error, '/admin/incoming/{batch_id}')
    return data as IncomingCard
  },
}

export const hrEventsApi = {
  async places(): Promise<HrPlace[]> {
    const { data, error } = await client.GET('/admin/hr-events/places')
    if (error) raise(error, '/admin/hr-events/places')
    return data as HrPlace[]
  },
  /** очередь ждущих решений — по всем пакетам и «Заменить во всех местах» */
  async decisions(): Promise<HrDecision[]> {
    const { data, error } = await client.GET('/admin/hr-events/decisions')
    if (error) raise(error, '/admin/hr-events/decisions')
    return data as HrDecision[]
  },
  async decide(decisionId: number, action: 'apply' | 'skip', reason = '', comment = ''): Promise<HrDecision> {
    const path = action === 'apply' ? '/admin/hr-events/decisions/{decision_id}/apply'
      : '/admin/hr-events/decisions/{decision_id}/skip'
    const { data, error } = await client.POST(path, {
      params: { path: { decision_id: decisionId } },
      body: action === 'skip' ? { reason, comment } as never : undefined,
    })
    if (error) raise(error, path)
    return data as HrDecision
  },
  async replacePreview(employeeId: number): Promise<HrEvents> {
    const { data, error } = await client.GET('/admin/hr-events/employees/{employee_id}/replace-preview', {
      params: { path: { employee_id: employeeId } },
    })
    if (error) raise(error, '/admin/hr-events/employees/{employee_id}/replace-preview')
    return data as HrEvents
  },
  async replace(employeeId: number): Promise<HrEvents> {
    const { data, error } = await client.POST('/admin/hr-events/employees/{employee_id}/replace', {
      params: { path: { employee_id: employeeId } },
    })
    if (error) raise(error, '/admin/hr-events/employees/{employee_id}/replace')
    return data as HrEvents
  },
}

/** Тихая отправка активности (навигация/действия) — не мешает и не ломает переходы. */
export async function postActivity(body: { type: string; section: string; detail: Record<string, unknown> }): Promise<void> {
  await client.POST('/admin/activity', { body: body as never }).catch(() => undefined)
}

/** Трейкинг действия для админ-аналитики (type: 'action'): что и над кем. */
export function trackAction(section: string, detail: Record<string, unknown>): void {
  postActivity({ type: 'action', section, detail }).catch(() => undefined)
}

export { qs }


// ---- контур заданий (унифицированные активности ревью) -----------------------

export type AssignmentProgressMatrix = {
  type_code: string; specialty: string; version: number; matrix_id: number
  covered: number; total: number; complete: boolean
}

/** Ответственный manager-стороны (change assessment-session-responsibles): имена и
 *  состояние отдаются только администратору; первый в списке — действующий. */
export type ResponsibleRef = {
  employee_id: number; full_name: string
  /** сотрудник деактивирован в кадрах */
  is_active: boolean
  /** роль учётной записи позволяет оценивать этот тип */
  can_assess: boolean
}
/** Действующее разрешение «оставить на этой сессии» (change
 *  competency-assessor-exception): кто и когда разрешил; приходит всем зрителям. */
export type SidePermission = {
  employee_id: number; granted_by_user_id: number
  granted_by_name: string; granted_at: string
}
/** Сторона-анкета сессии ассесмента (change 3): статус подтверждения, атрибуция;
 *  can_confirm — вердикт бэка, кто вправе подтвердить сторону (отдаётся только
 *  для открытой сессии и авторизованного зрителя); responsibles/acting_employee_id/
 *  at_risk — состав ответственных с состоянием (только администратору). */
/** сторона «требует повторного подтверждения»: подтвердившего её исполнителя исключили
 *  из оценки, оценки сохранены (change competency-assessor-reconfirmation); by_name и
 *  reason_text — кто и почему снял подтверждение, словами и с датой (приказ 22.12).
 *  Один вид у стороны сессии и строки задания реестра — подсказка в обоих местах
 *  перечисляет одни факты (change tooltip-lines, К18) */
export type ReconfirmationRecord = {
  employee_id: number
  employee_name: string | null
  at: string
  by_user_id?: number | null
  by_name?: string | null
  reason_text?: string
}

export type SessionSide = {
  role: 'self' | 'manager'; type_code: string | null
  status: 'draft' | 'submitted'
  return_comment?: string
  /** сторона «требует повторного подтверждения»: подтвердившего её исполнителя
   *  исключили из оценки, оценки сохранены (change competency-assessor-
   *  reconfirmation) — только у стороны в работе; by_name/reason_text — кто и
   *  почему снял подтверждение, словами и с датой (приказ 22.12) */
  reconfirmation?: ReconfirmationRecord | null
  responsibles?: ResponsibleRef[]
  /** действующий — первый в списке responsibles */
  acting_employee_id?: number | null
  /** имя действующего — держателям права матриц (не-админам responsibles не приходит) */
  acting_name?: string | null
  /** «под угрозой срыва»: действующий не может оценивать тип */
  at_risk?: boolean
  /** действующее разрешение администратора (change competency-assessor-exception) */
  permission?: SidePermission | null
  /** сторона ждёт решения: исполнитель активен, но право роли потерял и разрешения
   *  нет (только держателям ROLE_U_COMPETENCY_MATRIX) */
  awaiting_decision?: boolean
  /** история разрешений стороны с причинами и отменами (только суперюзеру) */
  permissions?: { employee_id: number; granted_by_user_id: number; granted_at: string
    reason: string; revoked_by_user_id?: number; revoked_at?: string }[]
  can_confirm?: boolean
  /** отказ не по роли: смотрящий — держатель права, но не действующий
   *  (запасной или вне списка); причина — вердикт бэка, не вывод фронта */
  confirm_block?: 'not_acting'
  proxy_saves?: { employee_id: number; user_id: number; at: string }[]
  confirmed_by?: number
  /** закрыта системой принудительным закрытием, а не исполнителем */
  forced?: boolean
}
export type StageRow = { type_code: string; covered: number; total: number
  done: { name: string; level: string }[]; missing: string[] }
export type SideCompleteness = { covered: number; total: number; stages: StageRow[] }
/** Комментарий оценивающего к этапу стороны (change 3 v5): по связке
 *  (сессия, сторона/тип, автор); author_name приходит только администратору,
 *  свой комментарий исполнитель опознаёт по author_user_id. */
export type SideComment = { role: 'self' | 'manager'; type_code: string
  author_user_id: number; author_name: string | null; comment: string
  updated_at: string | null }
/** Утверждающий сессии для отображения; null — утверждает администратор. */
export type ApproverRef = { id: number; full_name: string } | null
/** Админ-вид «кто что подтвердил»: назначенные, фактический исполнитель, статус. */
export type ParticipantRow = {
  role: 'self' | 'manager'; type_code: string | null; status: string
  assigned: { id: number; full_name: string }[]
  confirmed_by: string | null
  proxy_saves: { id: number; full_name: string }[]
}
export type ApprovalQueueRow = {
  session_id: number
  employee: { id: number; name: string; grade: string | null
              functional_group: string | null; org_unit: string | null }
  goal: string; deadline: string
  /** живые системные оценки сессии и признак принудительного закрытия стороны
   *  (change assessment-session-review: предупреждение утверждающему) */
  defaults: number; forced: boolean
  /** стадия и момент требования — порядок внимания хаба (Т12, lists-attention-first);
   *  необязательные: старые читатели и моки их не передают */
  stage?: number | null; moment?: string | null
  sides: { role: 'self' | 'manager'; type_code: string | null; status: string }[]
  participants: ParticipantRow[] | null
}
/** Строка «требует разбора» хаба «Оценки» (GET /competencies/review-queue):
 *  утверждающему — его утверждённые, администратору — все. */
export type ReviewQueueRow = {
  session_id: number
  employee: { id: number; name: string; grade: string | null
              functional_group: string | null; org_unit: string | null }
  goal: string; status: string
  defaults_at_close: number; forced: boolean
  /** стадия и момент требования — порядок внимания хаба (Т12, lists-attention-first);
   *  необязательные: старые читатели и моки их не передают */
  stage?: number | null; moment?: string | null
}
export type QuestionnaireRow = {
  session_id: number
  employee: { id: number; name: string; grade: string | null
              functional_group: string | null; org_unit: string | null }
  goal: string; deadline: string; status: string
  sides: { role: 'self' | 'manager'; type_code: string | null; status: string
           covered: number; total: number; returned: boolean }[]
}
/** Событие ленты «История сессии» (приказ 22.12, order:21): кто, когда и что
 *  сделал — единый формат бэка; actor null — система. */
export type SessionHistoryEvent = {
  at: string
  type: 'session' | 'side' | 'mark' | 'comment' | 'responsible' | 'deadline'
        | 'review' | 'approver'
  actor: { id: number; name: string | null } | null
  summary: string
  entity: { kind: string; id: number; label: string }
}
/** Ответ ленты истории сессии: шапка сессии + события в порядке времени. */
export type SessionHistory = {
  session: { id: number; employee_id: number; employee_name: string | null
             goal: string; status: string; deadline: string; launch_id: number | null }
  events: SessionHistoryEvent[]
}
export type AssignmentDto = {
  id: number
  kind: string
  kind_title: string
  status: 'pending' | 'notified' | 'done' | 'cancelled'
  due_date: string | null
  overdue: boolean
  /** почему открытое задание не требует действия (null — активно) */
  blocked_reason: string | null
  session_id?: number | null
  session_status?: string | null
  /** цель сессии ассесмента (null — задание без сессии) */
  session_goal?: string | null
  /** дедлайн сессии ассесмента (ISO-дата) */
  session_deadline?: string | null
  /** комментарий утверждающего к возврату этой стороны (change 3 v5) */
  return_comment?: string | null
  /** что ещё не подтверждено в сессии, пока «моя часть готова» (роли/типы, без имён) */
  session_waiting?: { role: string; type_code: string | null }[] | null
  /** сторона задания возвращена на доработку: подтверждённое прежде задание
   *  устарело (исполнителю выдано новое активное) — не «моя часть готова» */
  side_returned?: boolean
  /** задание выполняется по разрешению администратора (change
   *  competency-assessor-exception): право роли снято, только эта сессия */
  by_permission?: boolean
  /** сторона на повторном подтверждении: кого, когда, кем и почему исключили из оценки
   *  (change competency-assessor-reconfirmation) — метка у задания */
  reconfirmation?: ReconfirmationRecord | null
  assignee: { id: number; name: string | null }
  subject: { id: number; name: string | null; grade: string | null
             functional_group: string | null; org_unit: string | null
             position: string | null } | null
  context: Record<string, unknown>
  created_at: string | null
  done_at: string | null
  launch_id: number | null
  /** стадия (место сущности в своей машине) и момент требования (срок, без него —
   *  возникновение) — порядок внимания хаба (Т12, lists-attention-first) */
  stage?: number | null
  moment?: string | null
  progress: { matrices: AssignmentProgressMatrix[] }
  // детали peer-задания (GET /assignments/{id})
  role?: string
  cycle_id?: number | null
  achievements?: { text: string; self_rating?: string | null }[] | null
  self_submitted?: boolean
  review?: { ratings: { ach_index: number; letter: string }[]; free_text: string } | null
}

/** Строка списка запусков (GET /admin/competency-reassessment/launches): запуск —
 *  сущность (переоценка компетенций и оценка коллег) со сводкой, без состава —
 *  состав живёт в карточке запуска (change assessment-launch-linkage).
 *  status 'draft' — черновик запуска (сессий ещё нет, состав — из выборки). */
export type LaunchRow = {
  id: number
  kind: string
  source: string
  cycle_id: number | null
  created_at: string | null
  due_date: string | null
  cancelled_at: string | null
  /** кто запустил; null — автор не записан (запуски, засыпанные миграцией) */
  created_by: { id: number; name: string } | null
  status: 'draft' | 'active' | 'completed' | 'cancelled'
  /** заполненная сессия — самооценка и все оценки подтверждены */
  counts: {
    employees: number; sessions: number; sessions_filled: number; on_approval: number
    tasks_open: number; tasks_done: number; tasks_total: number
  }
}
export type LaunchListFilter = {
  kind?: string; status?: string; org_unit_id?: number; created_by?: number; q?: string
  /** состояние рабочего списка (Т12): open — черновики и запуски в работе */
  state?: AttentionState
}
/** Почему сотрудник пропущен запуском целиком: у строки предпросмотра и в сводке
 *  запуска. text называет суть (тип, дату, номер), ссылки — по коду причины. */
export type LaunchBlock = {
  code: 'open_session' | 'min_period' | 'no_executors'
  text: string
  /** минимальный период: с какого дня запуск возможен */
  available_from: string | null
  /** открытая сессия: сама сессия и её запуск */
  session_id: number | null
  launch_id: number | null
  /** нет ответственного: типы, где некому оценивать, и версия для реестра */
  missing_types: { type_code: string; type_name: string; version_id: number | null }[] | null
}
export type LaunchPreviewRow = {
  employee_id: number
  name: string
  org_unit: string | null
  grade: string | null
  /** система может запустить — только у таких строк есть галочка */
  create: boolean
  /** пропуск целиком; null — сессия создаётся */
  block: LaunchBlock | null
  /** что произойдёт по этапам: самооценка и оценка по каждому типу */
  parts: {
    stage: 'self' | 'manager'; type_code: string | null; type_name: string | null
    /** «create» либо текст причины, почему этап не создаётся */
    verdict: string
    executors: { id: number; name: string }[]
    duplicate_id: number | null
  }[]
}
/** Карточка запуска: строка списка + пропущенные при запуске; состав — реестры с фильтром
 *  по запуску; employee_ids — сотрудники запуска для «Повторить запуск».
 *  У черновика (status 'draft') — сохранённая выборка шага 1 (selection) и настройки
 *  строк (excluded/responsibles), skipped_ids — кого система не запустит (заказчик
 *  16.12: чистый черновик) — возобновление мастера (/new?draft=ID). */
export type LaunchCard = LaunchRow & {
  skipped: { employee_id: number; name: string; block: LaunchBlock }[]
  employee_ids: number[]
  selection?: LaunchDraftSelection | null
  excluded?: number[]
  responsibles?: { employee_id: number; type_code: string; responsible_id: number }[]
  skipped_ids?: number[]
}

export type ReassessmentSummary = {
  launch_id?: number
  preexisting_open?: number
  freshness_days?: number
  selected: number
  /** по видам; оценки — по каждому типу скоупа (soft, hard и типы из реестра) */
  created: { 'competency-self': number; 'competency-manager-soft': number;
    'competency-manager-hard': number; [kind: string]: number }
  skipped: Record<string, string[]>
  /** сотрудник → «тип: кто из реестра оценить не может (причина)» — та же расшифровка строкой, что в тексте блока */
  no_assessor_details: Record<string, string>
  /** сотрудники запускаемых строк черновика с незавершённой работой в том запуске
   *  (объект или исполнитель открытого задания) — предупреждение называет их */
  previous_unfinished?: { launch_id: number; source: string; open_count: number;
                          employee_ids: number[] }[]
  /** шаг «Проверьте список»: по сотруднику — что произойдёт или причина пропуска (только предпросмотр) */
  rows?: LaunchPreviewRow[]
}

export const assignmentsApi = {
  async mine(cycleId?: number): Promise<AssignmentDto[]> {
    const { data, error } = await client.GET('/assignments/mine', {
      params: { query: { cycle_id: cycleId } as never },
    })
    if (error) raise(error, '/assignments/mine')
    return data as never
  },
  async subordinates(): Promise<AssignmentDto[]> {
    const { data, error } = await client.GET('/assignments/subordinates')
    if (error) raise(error, '/assignments/subordinates')
    return data as never
  },
  async detail(id: number): Promise<AssignmentDto> {
    const { data, error } = await client.GET('/assignments/{assignment_id}', {
      params: { path: { assignment_id: id } },
    })
    if (error) raise(error, '/assignments/{assignment_id}')
    return data as never
  },
  async cancel(id: number, reason: string, comment = ''): Promise<{ ok: boolean }> {
    const { data, error } = await client.POST('/assignments/{assignment_id}/cancel', {
      params: { path: { assignment_id: id } }, body: { reason, comment },
    })
    if (error) raise(error, '/assignments/{assignment_id}/cancel')
    return data as never
  },
}

export type RegistryFilters = {
  kind?: string; status?: string; assignee_id?: number; subject_id?: number
  launch_id?: number; assignment_id?: number
  /** объект — в подразделении или любом его потомке */
  org_unit_id?: number
  /** задания сессий через запятую — ссылка-«изучить» из диалога аннулирования */
  session_ids?: string
  /** цикл — ссылкой-числом гайда стадии карточки цикла (?cycle_id=N) */
  cycle_id?: number
  overdue?: boolean; q?: string; page?: number; page_size?: number
  sort_by?: string; sort_order?: 'asc' | 'desc'
  /** состояние рабочего списка (Т12): open — ждущие исполнителя (pending, notified) */
  state?: AttentionState
}

export const adminAssignmentsApi = {
  async list(filters: RegistryFilters = {}): Promise<{
    total: number; items: AssignmentDto[]; kind_titles: Record<string, string>
    /** overdue — число строк для плашки «Просрочено» под остальными фильтрами;
     *  open / closed — числа состояния (Т12) */
    counts: { overdue: number } & StateCounts
  }> {
    const { data, error } = await client.GET('/admin/assignments', {
      params: { query: filters as never },
    })
    if (error) raise(error, '/admin/assignments')
    return data as never
  },
  /** sessions_cancelled — сессии ассесмента, отменённые вместе с последними
   *  открытыми заданиями; причина обязательна (Ф6, пресет assignment-cancel-reason). */
  async cancel(id: number, reason: string, comment = ''): Promise<{ ok: boolean; sessions_cancelled: number[] }> {
    const { data, error } = await client.POST('/admin/assignments/{assignment_id}/admin-cancel', {
      params: { path: { assignment_id: id } }, body: { reason, comment },
    })
    if (error) raise(error, '/admin/assignments/{assignment_id}/admin-cancel')
    return data as never
  },
  async remind(id: number): Promise<{ ok: boolean; sent: number }> {
    const { data, error } = await client.POST('/admin/assignments/{assignment_id}/remind', {
      params: { path: { assignment_id: id } },
    })
    if (error) raise(error, '/admin/assignments/{assignment_id}/remind')
    return data as never
  },
  async bulk(action: 'cancel' | 'remind', ids: number[], reason = '', comment = ''): Promise<{
    ok: boolean; requested: number; applied: number; sessions_cancelled: number[]
  }> {
    const { data, error } = await client.POST('/admin/assignments/bulk', {
      body: { action, ids, reason, comment } as never,
    })
    if (error) raise(error, '/admin/assignments/bulk')
    return data as never
  },
}

export type ReassessmentSelection = {
  functional_group?: string | null
  org_unit_id?: number | null
  employee_ids?: number[]
  /** поиск по фамилии — пересекается с остальными фильтрами (мастер запуска) */
  q?: string | null
  due_date?: string | null
  /** причина административного исключения минимального периода (только админ) */
  reason?: string | null
  /** точечный выбор действующего в черновике запуска: сотрудник × тип → ответственный */
  responsibles?: { employee_id: number; type_code: string; responsible_id: number }[]
  /** конвертация черновика в запуск (draft получает тот же launch_id) */
  draft_id?: number | null
}

/** Выборка шага 1 мастера, сохраняемая в черновике запуска (launch-drafts). */
export type LaunchDraftSelection = {
  functional_group: string | null
  org_unit_id: number | null
  q: string | null
  employee_ids: number[]
  due_date: string | null
  reason: string | null
}
/** Тело черновика: выборка (employee_ids — строки таблицы, сервер проверяет, что каждого
 *  запустит), skipped_ids — кого система не запустит (для показа причин и пересчёта),
 *  настройки строк (исключения, явные действующие). */
export type LaunchDraftBody = {
  selection: LaunchDraftSelection
  skipped_ids: number[]
  excluded: number[]
  responsibles: { employee_id: number; type_code: string; responsible_id: number }[]
}
/** Ответ сохранения черновика: id черновика и время последней правки. */
export type LaunchDraftSaved = { id: number; updated_at: string }

export const reassessmentApi = {
  // --- черновики запуска (change launch-drafts): путь появится в схеме с бэком —
  //     литералы кастованы, тела и ответы типизированы локально (контракт change'а)
  async createDraft(body: LaunchDraftBody): Promise<LaunchDraftSaved> {
    const { data, error } = await client.POST('/admin/competency-reassessment/draft' as never,
                                              { body } as never)
    if (error) raise(error, '/admin/competency-reassessment/draft')
    return data as never
  },
  /** 409 — черновик уже запущен; черновики общие: правит любой с правом запуска.
   *  422 — в составе сотрудник, которого система не запустит (состав не изменился) */
  async saveDraft(id: number, body: LaunchDraftBody): Promise<LaunchDraftSaved> {
    const { data, error } = await client.PUT(`/admin/competency-reassessment/draft/${id}` as never,
                                             { body } as never)
    if (error) raise(error, `/admin/competency-reassessment/draft/${id}`)
    return data as never
  },
  async deleteDraft(id: number): Promise<void> {
    const { error } = await client.DELETE(`/admin/competency-reassessment/draft/${id}` as never)
    if (error) raise(error, `/admin/competency-reassessment/draft/${id}`)
  },
  /** «Повторить запуск» → новый черновик с составом прежнего запуска */
  async repeatLaunch(id: number): Promise<{ id: number }> {
    const { data, error } = await client.POST(`/admin/launches/${id}/repeat` as never)
    if (error) raise(error, `/admin/launches/${id}/repeat`)
    return data as never
  },
  async preview(body: ReassessmentSelection): Promise<ReassessmentSummary> {
    const { data, error } = await client.POST('/admin/competency-reassessment/preview', {
      body: body as never,
    })
    if (error) raise(error, '/admin/competency-reassessment/preview')
    return data as never
  },
  async launch(body: ReassessmentSelection): Promise<ReassessmentSummary> {
    const { data, error } = await client.POST('/admin/competency-reassessment/launch', {
      body: body as never,
    })
    if (error) raise(error, '/admin/competency-reassessment/launch')
    return data as never
  },
  /** список запусков — рабочий список (Т12): порядок внимания задаёт сервер, counts —
   *  числа состояния под прочими фильтрами */
  async launches(filters: LaunchListFilter = {}): Promise<{ items: LaunchRow[]; counts: StateCounts }> {
    const { data, error } = await client.GET('/admin/competency-reassessment/launches', {
      params: { query: filters as never },
    })
    if (error) raise(error, '/admin/competency-reassessment/launches')
    return data as never
  },
  async launchCard(id: number): Promise<LaunchCard> {
    const { data, error } = await client.GET('/admin/competency-reassessment/launches/{launch_id}', {
      params: { path: { launch_id: id } },
    })
    if (error) raise(error, '/admin/competency-reassessment/launches/{launch_id}')
    return data as never
  },
  async cancelLaunch(id: number, reason: string, comment = ''): Promise<{ ok: boolean; cancelled: number }> {
    const { data, error } = await client.POST('/admin/launches/{launch_id}/cancel', {
      params: { path: { launch_id: id } }, body: { reason, comment },
    })
    if (error) raise(error, '/admin/launches/{launch_id}/cancel')
    return data as never
  },
  /** side_closed — сторона после закрытия полна и зафиксирована системой;
   *  причина обязательна (Ф6, пресет markup-force-close-reason). */
  async forceClose(body: { employee_id: number; matrix_id: number; assessor_kind: string; reason: string; comment?: string }): Promise<{
    system_marks: number; assessed_on: string; closed_assignments: number[]
    side_closed: boolean; session_status: string
  }> {
    const { data, error } = await client.POST('/admin/competency-reassessment/force-close', {
      body: body as never,
    })
    if (error) raise(error, '/admin/competency-reassessment/force-close')
    return data as never
  },
}

// ---- запуск цикла (change cycle-launch): черновик мастера → цикл в подготовке ----
// Ответы эндпоинтов в контракте не типизированы (unknown) — формы локально,
// по факту сервиса app/reviews/cycle_launch.py.

/** Фильтры состава: все непустые пересекаются; поимённые employee_ids добавляются
 *  к пересечению; подразделение — с потомками; без фильтров — все активные. */
export type CycleLaunchSelection = {
  org_unit_ids: number[]
  functional_groups: string[]
  grades: string[]
  position_ids: number[]
  employee_ids: number[]
}
/** Исключённый из состава — с причиной; повторное включение причину снимает.
 *  reason — пресет справочника cycle-exclude-reason (у черновиков до пресетов в мастере —
 *  свободный текст: при запуске сервер оформляет его пресетом «Другое»), comment —
 *  необязательный комментарий; на строку участника при запуске ложатся раздельно. */
export type CycleLaunchExcluded = { employee_id: number; reason: string; comment?: string }
/** Настройки будущего цикла: имя (пустое — «Черновик №N»), период, дедлайны
 *  стадий; сервер проверяет при запуске (дубль имени — 409, правила — те же,
 *  что валидатор формы: settingsIssues в domain/cycleLaunch.ts). prev_cycle_id —
 *  только у старых черновиков: поле из формы убрано (приказ 20.12), форма его
 *  больше не шлёт. */
export type CycleLaunchSettings = {
  name: string
  period_start: string | null
  period_end: string | null
  stage_deadlines: Record<string, string>
  prev_cycle_id?: number | null
}
/** Тело черновика: сохраняется целиком при каждой правке (автосохранение);
 *  confirmed_step — последняя подтверждённая ступень мастера (хранит сервер). */
export type CycleLaunchDraftBody = {
  selection: CycleLaunchSelection
  excluded: CycleLaunchExcluded[]
  settings: CycleLaunchSettings
  confirmed_step: string | null
}
/** Ответ сохранения/создания черновика: id и время последней правки. */
export type CycleLaunchSaved = { id: number; updated_at: string | null }

/** Числа состава (summary запуска и предпросмотр черновика); check — снимок
 *  отчёта проверки на момент запуска, поимённо с именами на тот момент. */
export type CycleLaunchSnapshotIssue = {
  code: string; text: string; count: number
  employees: { id: number; name: string }[]
}
export type CycleLaunchSummary = {
  employees: number
  out_of_scope: number
  excluded: number
  check?: { blocking: CycleLaunchSnapshotIssue[]; warnings: CycleLaunchSnapshotIssue[] } | null
}

/** Строка списка людей запуска (GET …/people): участники, исключённые (reason —
 *  причина), вне состава (reason — пометка «вне состава запуска»). */
export type CycleLaunchPerson = {
  employee_id: number
  name: string
  reason: string | null
  org_unit: string | null
  org_unit_id: number | null
  grade: string | null
  functional_group: string | null
  position: string | null
}
/** Фасеты — числа по каждому значению под остальными фильтрами (Т9): у состава
 *  — подразделения, грейды, функц-группы; у исключённых — причины. */
export type CycleLaunchFacets = {
  org_units: { id: number; name: string; count: number }[]
  grades: { grade: string; count: number }[]
  functional_groups: { name: string; count: number }[]
  reasons: { reason: string; count: number }[]
}
export type CycleLaunchPeopleParams = {
  group?: 'composition' | 'excluded' | 'out_of_scope'
  q?: string | null
  org_unit_id?: number | null
  grade?: string | null
  functional_group?: string | null
  position?: string | null
  /** причина (вкладка исключённых; «—» — без причины) */
  reason?: string | null
  sort_by?: 'name' | 'org_unit' | 'grade' | 'position'
  sort_order?: 'asc' | 'desc'
  offset: number
  limit: number
}
export type CycleLaunchPeople = {
  total: number
  rows: CycleLaunchPerson[]
  /** всегда все четыре массива; заполнены только фасеты своей группы */
  facets: CycleLaunchFacets
}

/** строка реестра «Анкеты цикла»: права действий считает сервер (can_* — по правам
 *  и состоянию анкеты); has_peers — итоговый набор пиров не пуст */
export type SelfReviewRow = {
  id: number; cycle_id: number; employee_id: number; employee_name: string
  department_id: number | null; department: string | null; manager_name: string | null
  status: string; status_label: string
  submitted_at: string | null; accepted_at: string | null
  /** стадия и момент требования — порядок внимания хаба (Т12, lists-attention-first);
   *  необязательные: старые читатели и моки их не передают */
  stage?: number | null; moment?: string | null
  peers_count: number; has_peers: boolean
  /** специализация (функц-группа) и грейд сотрудника — строка хаба «Оценки» */
  spec: string | null; grade: string | null
  return_comment: string | null
  can_accept: boolean; can_return: boolean; can_reopen: boolean; can_correct: boolean; can_send: boolean
}

export type SelfReviewRegistry = {
  items: SelfReviewRow[]; total: number
  /** числа плашек статусов и варианты фильтра руководителя — сервер под
   *  остальными фильтрами (Т9: вариант = число строк под ним) */
  facets: { status: Record<string, number>; manager: { id: number; name: string; count: number }[] }
  /** числа плашек состояния (Т12): открыто — «Отправлена» и «Запрошена правка» */
  counts?: StateCounts
  no_peers: number
}

/** одна анкета реестра: достижения — редактору окна «Исправить» */
export type SelfReviewCard = {
  id: number; cycle_id: number; employee_id: number; employee_name: string
  achievements: { text: string; self_rating?: string | null }[]
  status: string; status_label: string; return_comment: string | null; submitted_at: string | null
}

export type SelfReviewRegistryQuery = {
  cycle_id: number
  status?: string | null; department_id?: number | null; manager_id?: number | null
  q?: string | null
  scope?: 'to_accept' | null
  /** состояние рабочего списка (Т12): без параметра — все состояния */
  state?: AttentionState | null
  page?: number; page_size?: number
  sort_by?: string | null; sort_order?: 'asc' | 'desc'
}

/** Строка списка раздела: черновик и запуск — одна сущность; статус производный. */
export type CycleLaunchRow = {
  id: number
  status: 'draft' | 'active' | 'completed'
  /** сервер: settings.name или «Черновик №N» — номер сущности на фронте через «#» */
  name: string
  author: { id: number; name: string } | null
  created_at: string | null
  /** последняя правка черновика — колонка «Дата» («Изменён») у черновика */
  updated_at: string | null
  launched_at: string | null
  cycle_id: number | null
  /** число сотрудников состава (на черновике считается запросом) */
  employees: number
  summary: CycleLaunchSummary | null
}

/** Строка таблицы состава (POST /preview): роли сотрудника; пустая роль — null. */
export type CycleLaunchPreviewRow = {
  employee_id: number
  name: string
  org_unit: string | null
  grade: string | null
  position: string | null
  manager: { id: number; name: string } | null
  functional_manager: { id: number; name: string } | null
  peer_count: number
  /** оценивающие по типам компетенций скоупа сотрудника */
  executors: { type_code: string; executors: { id: number; name: string }[] }[]
}
export type CycleLaunchPreview = {
  total: number
  rows: CycleLaunchPreviewRow[]
  /** id всего состава, поиск q его не сужает — «кто уже в составе» на любой странице */
  composition_ids: number[]
  /** активных сотрудников вне состава */
  out_of_scope: number
  excluded_count: number
  /** исключённые с причинами — список «Не включены» */
  excluded_rows: CycleLaunchExcluded[]
}

/** Проблема проверки состава: text — по-русски с числом и списком; путь исправления —
 *  в тексте и по коду (no_manager — карточка сотрудника, no_executors — реестр). */
export type CycleLaunchIssue = { code: string; text: string; count: number; employee_ids: number[] }
export type CycleLaunchCheck = {
  blocking: CycleLaunchIssue[]
  warnings: CycleLaunchIssue[]
  /** сотрудник → его коды проблем */
  employees: Record<string, string[]>
}

/** Карточка запуска: строка списка + params (с подтверждённой ступенью),
 *  summary (со снимком проверки), цикл запуска. */
export type CycleLaunchCard = CycleLaunchRow & {
  updated_at: string | null
  params: { selection: CycleLaunchSelection; excluded: CycleLaunchExcluded[]
            settings: CycleLaunchSettings; confirmed_step?: string | null }
  cycle: { id: number; name: string; stage: string
           period_start: string | null; period_end: string | null
           stage_deadlines: Record<string, unknown> } | null
}

/** Ответ запуска: тот же черновик стал запуском; цикл создан в подготовке. */
export type CycleLaunchSummaryOut = { launch_id: number; cycle_id: number } & CycleLaunchSummary

export const cycleLaunchApi = {
  async createDraft(body: CycleLaunchDraftBody): Promise<CycleLaunchSaved> {
    const { data, error } = await client.POST('/admin/cycle-launch/drafts', { body: body as never })
    if (error) raise(error, '/admin/cycle-launch/drafts')
    return data as never
  },
  /** черновики и запуски — рабочий список (Т12): state=open — черновики и запущенные
   *  циклы; без state — все; порядок внимания задаёт сервер */
  async list(state?: AttentionState): Promise<{ items: CycleLaunchRow[]; counts: StateCounts }> {
    const { data, error } = await client.GET('/admin/cycle-launch/drafts',
      { params: { query: { state } } })
    if (error) raise(error, '/admin/cycle-launch/drafts')
    return data as never
  },
  async card(id: number): Promise<CycleLaunchCard> {
    const { data, error } = await client.GET('/admin/cycle-launch/drafts/{draft_id}', {
      params: { path: { draft_id: id } },
    })
    if (error) raise(error, '/admin/cycle-launch/drafts/{draft_id}')
    return data as never
  },
  /** 409 — черновик уже запущен; 422 — в составе неактивный/несуществующий
   *  сотрудник (хранимый черновик не меняется); черновики общие */
  async saveDraft(id: number, body: CycleLaunchDraftBody): Promise<CycleLaunchSaved> {
    const { data, error } = await client.PUT('/admin/cycle-launch/drafts/{draft_id}', {
      params: { path: { draft_id: id } }, body: body as never,
    })
    if (error) raise(error, '/admin/cycle-launch/drafts/{draft_id}')
    return data as never
  },
  async deleteDraft(id: number): Promise<void> {
    const { error } = await client.DELETE('/admin/cycle-launch/drafts/{draft_id}', {
      params: { path: { draft_id: id } },
    })
    if (error) raise(error, '/admin/cycle-launch/drafts/{draft_id}')
  },
  /** таблица состава постранично; поиск q — по таблице, состав не меняет */
  async preview(body: { selection: CycleLaunchSelection; excluded: CycleLaunchExcluded[]
                        q?: string | null; offset: number; limit: number }): Promise<CycleLaunchPreview> {
    const { data, error } = await client.POST('/admin/cycle-launch/preview', { body: body as never })
    if (error) raise(error, '/admin/cycle-launch/preview')
    return data as never
  },
  /** отчёт проверки состава — та же функция, что у запуска */
  async check(body: { selection: CycleLaunchSelection; excluded: CycleLaunchExcluded[] }): Promise<CycleLaunchCheck> {
    const { data, error } = await client.POST('/admin/cycle-launch/check', { body: body as never })
    if (error) raise(error, '/admin/cycle-launch/check')
    return data as never
  },
  /** запуск черновика: блокирующие — 409, дубль имени — 409, без имени — 422 */
  async launch(draftId: number): Promise<CycleLaunchSummaryOut> {
    const { data, error } = await client.POST('/admin/cycle-launch/launch',
                                              { body: { draft_id: draftId } as never })
    if (error) raise(error, '/admin/cycle-launch/launch')
    return data as never
  },
  /** списки запуска постранично: состав с фасетами / исключённые с причинами /
   *  вне состава; черновик — 409 (состав виден в мастере) */
  async people(launchId: number, params: CycleLaunchPeopleParams): Promise<CycleLaunchPeople> {
    const { data, error } = await client.GET('/admin/cycle-launch/drafts/{draft_id}/people', {
      params: { path: { draft_id: launchId },
                query: { ...params } as never },
    })
    if (error) raise(error, '/admin/cycle-launch/drafts/{draft_id}/people')
    return data as never
  },
}

// ---- реестр сессий ассесмента в админке (change assessment-session-admin-registry) ----
// Каталог машины сессии — единый каталог машин: statesApi.machines (StateMachinesSection).

/** Строка реестра сессий (GET /admin/competency-sessions). */
export type AdminSessionRow = {
  id: number; employee: { id: number; full_name: string }
  org_unit: { id: number; name: string } | null
  goal: string; status: string; deadline: string; overdue: boolean
  matrices: { id: number; type_code: string; version: number }[]
  self_marks: number; manager_marks: number; defaults: number; items_count: number
  forced: boolean; end_reason: string | null; end_comment: string | null
  /** причина аннулирования — значение справочника session-annul-reason */
  annul_reason: string | null
  /** системных оценок при закрытии и отметка разбора (change assessment-session-review) */
  defaults_at_close: number; needs_review: boolean
  reviewed_at: string | null; reviewed_by: string | null
  /** результат разбора и комментарий (change assessment-review-correction) */
  review_resolution: 'confirmed' | 'corrected' | null
  review_comment: string | null
  /** сколько раз продлевали дедлайн и последняя смена (change assessment-session-deadline-extension) */
  deadline_changes: number
  last_extension: { to: string; reason: string; at: string } | null
  /** типы, чей действующий не может оценивать, — «под угрозой срыва» (change
   *  assessment-session-responsibles); у закрытой сессии пуст */
  needs_replacement_types?: string[]
  /** каким запуском создана сессия — запуск есть у каждой (change assessment-launch-linkage) */
  launch_id: number
  /** задания сессии — все, с состоянием: этап, исполнитель, состояние, заполненность оценки по типу */
  tasks: SessionTaskRow[]
  created_at: string | null; closed_at: string | null
}
/** Задание сессии в строке реестра: связь «запуск → сессии → задания» */
export type SessionTaskRow = {
  id: number
  role: 'self' | 'manager' | 'approval'
  /** тип оценки для manager-задания */
  type_code: string | null
  type_name: string | null
  assignee_employee_id: number | null
  assignee_name: string | null
  status: string
  /** заполненность стороны: отметок из пунктов; null — этап без разметки (утверждение) */
  filled: number | null
  total: number | null
}
/** Типовая причина корректировки оценки (заказчик 16.12). */
export type CorrectionKind = 'error' | 'skipped' | 'decision' | 'other'
/** Отметки сессии для просмотра администратором (read-only). */
export type AdminSessionMarks = {
  session_id: number; status: string
  items: { item_id: number; item: string; type_code: string
    self: { level: string; comment: string; system: boolean;
      /** последняя корректировка (кто/когда/было/вид/причина) — только у исправленных */
      corrected?: { by: string; at: string; from: string | null
        kind: CorrectionKind; reason: string } } | null
    manager: { level: string; comment: string; system: boolean;
      corrected?: { by: string; at: string; from: string | null
        kind: CorrectionKind; reason: string } } | null }[]
}
/** Параметры реестра — те же поля в теле массового аннулирования ({filter}). */
export type SessionRegistryFilter = {
  status?: string; org_unit_id?: number; matrix_id?: number
  q?: string; overdue?: boolean; end_reason?: string
  /** точное значение справочника причин аннулирования */
  annul_reason?: string
  /** только сессии «требует разбора» (true); выключенный чекбокс поле не шлёт */
  needs_review?: boolean
  /** только заполненные — самооценка и все оценки подтверждены (счётчик карточки запуска) */
  filled?: boolean
  /** сессии одного запуска (change assessment-launch-linkage) */
  launch_id?: number
  /** сессии, где пользователь — утверждающий (ссылка остатков, change access-rights-matrix) */
  approver_id?: number
  /** состояние рабочего списка (Т12): open — активные и «требует разбора» */
  state?: AttentionState
}
/** Выборка аннулирования: ids выбранных ИЛИ фильтр реестра (ровно один). */
export type AnnulSelection = { ids?: number[]; filter?: SessionRegistryFilter }
export type AnnulPreview = {
  active: { count: number; names: string[]; employees: number }
  results: { count: number; names: string[]; employees: number }
  /** всего затронутых сотрудников — активные и с результатом */
  employees: number
  /** id всех затронутых сотрудников — ссылка «показать всех» на «Сотрудников» */
  employee_ids: number[]
  /** затронутые сессии — одна называется в заголовке диалога (номер, сотрудник, дата) */
  sessions: { id: number; employee_id: number; status: string; employee_name: string | null;
    created_at: string | null }[]
  /** открытые задания затронутых сессий — ссылкой в реестр заданий, с числом */
  open_tasks: number
  /** кто получит уведомление: сотрудники сессий и их действующие ответственные */
  notified_employee_ids: number[]
}
export type AnnulResult = {
  annulled: number[]; skipped: { id: number; reason: string }[]
  relaunched: { employee_id: number; session_id: number }[]
  relaunch_failed: { employee_id: number; detail: string }[]
}
export type ReviewResult = {
  reviewed: number[]; skipped: { id: number; reason: string }[]
}
/** Превью продления дедлайна: продлеваются только активные с более ранним дедлайном. */
export type DeadlinePreview = {
  extendable: { count: number; names: string[] }
  skipped_closed: number; skipped_later: number
  employees: number
}
export type DeadlineResult = {
  extended: number[]; skipped: { id: number; reason: string }[]
}
/** Сторона в чтении «Ответственные» (админ-эндпоинт change
 *  assessment-session-responsibles): состав с состоянием, действующий, «под
 *  угрозой». Состав меняют только события реестра версии и кадров — на сессии
 *  лишь выбирают действующего (заказчик 14.12: без «Кандидатов»). */
export type SessionResponsibleSide = {
  type_code: string | null; status: string
  responsibles: ResponsibleRef[]
  acting_employee_id: number | null
  at_risk: boolean
  /** действующее разрешение и признак «ждёт решения» (change
   *  competency-assessor-exception) — те же поля, что у стороны в сессии */
  permission?: SidePermission | null
  awaiting_decision?: boolean
}
export type SessionResponsibles = { sides: SessionResponsibleSide[] }
export type ResponsibleAction = 'act'
export type ResponsibleChange = {
  side: SessionResponsibleSide
  /** отменённые открытые задания прежнего действующего */
  cancelled: number[]
  /** созданное задание новому действующему, null — задание не менялось */
  created: number | null
}

/** Чтение реестра и каталога — ROLE_U_COMPETENCY_REASSESSMENT; аннулирование
 *  и отметки — только администратор (403 бэка, кнопки скрыты не-админу). */
/** Перечень «Оценивающие» — назначения сотрудник × версия × тип (change
 *  competency-wave-followups): фильтры сотрудник, версия, статус, наличие
 *  открытых сессий; страница и числа плашек — общего контракта списков */
export const adminAssessorsApi = {
  async registry(filters: { employee_id?: number; matrix_id?: number; status?: string
    open_sessions?: boolean; page?: number; page_size?: number
    sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<AssessorRegistryPage> {
    const { data, error } = await client.GET('/admin/competency-assessors', {
      params: { query: filters as never },
    })
    if (error) raise(error, '/admin/competency-assessors')
    return data as never
  },
}

export const adminSessionsApi = {
  /** counts — числа плашек быстрых фильтров под остальными условиями (без статуса
   *  и без самих плашек); сортировка — sort_by из колонок: id, kind, assignee,
   *  subject, status, due_date, launch, updated */
  async list(filters: SessionRegistryFilter & { page?: number; page_size?: number;
    sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<{
    items: AdminSessionRow[]; total: number
    counts: { overdue: number; needs_review: number; filled: number; on_approval: number } & StateCounts
  }> {
    const { data, error } = await client.GET('/admin/competency-sessions', {
      params: { query: filters as never },
    })
    if (error) raise(error, '/admin/competency-sessions')
    return data as never
  },
  async marks(sessionId: number): Promise<AdminSessionMarks> {
    const { data, error } = await client.GET('/admin/competency-sessions/{session_id}/marks', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, '/admin/competency-sessions/{session_id}/marks')
    return data as never
  },
  async annulPreview(selection: AnnulSelection): Promise<AnnulPreview> {
    const { data, error } = await client.POST('/admin/competency-sessions/annul/preview', {
      body: selection as never,
    })
    if (error) raise(error, '/admin/competency-sessions/annul/preview')
    return data as never
  },
  /** Аннулирование — одно действие для любых сессий: аннулируется и результат
   *  завершённой (подтверждение — на стороне интерфейса, в теле нет режимов).
   *  reason — значение справочника «Причины аннулирования сессии», comment — необязательный. */
  async annul(selection: AnnulSelection & { reason: string; comment?: string; relaunch?: boolean }): Promise<AnnulResult> {
    const { data, error } = await client.POST('/admin/competency-sessions/annul', {
      body: selection as never,
    })
    if (error) raise(error, '/admin/competency-sessions/annul')
    return data as never
  },
  /** «Разобрать сессию» (change assessment-session-review): помечает сессии с признаками,
   *  кто и когда закрыл разбор; resolution — результат разбора (по умолчанию
   *  подтверждено), comment — комментарий до 500 символов; неподходящие — в skipped. */
  async reviewed(selection: AnnulSelection & { resolution?: 'confirmed' | 'corrected';
    comment?: string }): Promise<ReviewResult> {
    const { data, error } = await client.POST('/admin/competency-sessions/reviewed', {
      body: selection as never,
    })
    if (error) raise(error, '/admin/competency-sessions/reviewed')
    return data as never
  },
  /** Превью продления дедлайна: ничего не пишет; «продлевать нечего» — не ошибка,
   *  а ответ с нулём (все сессии выборки закрыты/отменены/с дедлайном не раньше новой даты). */
  async deadlinePreview(selection: AnnulSelection, deadline: string): Promise<DeadlinePreview> {
    const { data, error } = await client.POST('/admin/competency-sessions/deadline/preview', {
      body: { ...selection, deadline } as never,
    })
    if (error) raise(error, '/admin/competency-sessions/deadline/preview')
    return data as never
  },
  /** Продление дедлайна (change assessment-session-deadline-extension): активным
   *  с более ранним дедлайном — новая дата, история, уведомление; причина 1–500. */
  async extendDeadline(selection: AnnulSelection, deadline: string, reason: string): Promise<DeadlineResult> {
    const { data, error } = await client.POST('/admin/competency-sessions/deadline', {
      body: { ...selection, deadline, reason } as never,
    })
    if (error) raise(error, '/admin/competency-sessions/deadline')
    return data as never
  },
  /** Выгрузка строк реестра по фильтру — xlsx (без пагинации). */
  async export(filters: SessionRegistryFilter): Promise<Blob> {
    const { data, error } = await client.GET('/admin/competency-sessions/export', {
      params: { query: filters as never },
      parseAs: 'blob',
    })
    if (error) raise(error, '/admin/competency-sessions/export')
    return data as Blob
  },
  /** Ответственные сторон сессии (change assessment-session-responsibles):
   *  состав с состоянием, действующий, «под угрозой срыва», кандидаты. */
  async responsibles(sessionId: number): Promise<SessionResponsibles> {
    const { data, error } = await client.GET('/admin/competency-sessions/{session_id}/responsibles', {
      params: { path: { session_id: sessionId } },
    })
    if (error) raise(error, '/admin/competency-sessions/{session_id}/responsibles')
    return data as never
  },
  /** Действие по ответственным manager-стороны: «act» — назначить действующим
   *  (причина обязательна, замена с отменой прежнего задания и уведомлением),
   *  «add»/«remove» — запасной. 409 подтверждённая сторона/не-open/действующий,
   *  422 причина/не кандидат — тексты бэка показываются на месте. */
  async setResponsible(sessionId: number, body: {
    type_code: string; action: ResponsibleAction; employee_id: number; reason?: string
  }): Promise<ResponsibleChange> {
    const { data, error } = await client.POST('/admin/competency-sessions/{session_id}/responsibles', {
      params: { path: { session_id: sessionId } },
      body: body as never,
    })
    if (error) raise(error, '/admin/competency-sessions/{session_id}/responsibles')
    return data as never
  },
}

/** Вид уведомления — строка каталога админки (change notifications-admin-registry):
 *  описание из единого реестра видов + состояние (для выключенного — кто и когда). */
export type NotificationKind = {
  code: string; title: string; trigger: string; audience: string; link: string
  machine: string | null; machine_title: string | null
  enabled: boolean; disabled_by: string | null; disabled_at: string | null
}
/** строка реестра уведомлений (in-app, все пользователи) */
export type NotificationRow = {
  id: number; user_id: number; recipient: string; event: string; title: string
  url: string | null; is_read: boolean; created_at: string | null
}

export const deliveryApi = {
  /** Каталог видов: описание и состояние каждого; channels — каналы, включённые
   *  в окружении сервера (одни на все виды) */
  async kinds(): Promise<{ channels: string[]; kinds: NotificationKind[] }> {
    const { data, error } = await client.GET('/admin/notifications/kinds')
    if (error) raise(error, '/admin/notifications/kinds')
    return data as never
  },
  /** Значения фильтра «Получатель» реестра — кто получал уведомления */
  async notificationRecipients(): Promise<{ user_id: number; name: string }[]> {
    const { data, error } = await client.GET('/admin/notifications/recipients')
    if (error) raise(error, '/admin/notifications/recipients')
    return data as never
  },
  /** Реестр уведомлений системы — только чтение; counts.unread — под фильтрами */
  async notifications(params: {
    event?: string; user_id?: number; date_from?: string; date_to?: string; unread?: boolean
    page?: number; page_size?: number; sort_by?: string; sort_order?: 'asc' | 'desc'
  } = {}): Promise<{ total: number; items: NotificationRow[]; counts: { unread: number } }> {
    const { data, error } = await client.GET('/admin/notifications', {
      params: { query: params as never },
    })
    if (error) raise(error, '/admin/notifications')
    return data as never
  },
  async outbox(params: { channel?: string; status?: string; event?: string;
                         page?: number; page_size?: number;
                         sort_by?: string; sort_order?: 'asc' | 'desc' } = {}): Promise<{
    total: number
    items: {
      id: number; channel: string; event: string; recipient: string; subject: string
      status: string; attempts: number; last_error: string | null
      created_at: string | null; sent_at: string | null
    }[]
  }> {
    const { data, error } = await client.GET('/admin/notifications/outbox', {
      params: { query: params as never },
    })
    if (error) raise(error, '/admin/notifications/outbox')
    return data as never
  },
}

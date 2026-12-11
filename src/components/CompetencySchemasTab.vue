<template>
  <div data-testid="competency-schemas">
    <div class="schemas-toolbar">
      <div>
        <h2 style="margin:0 0 4px">Матрицы компетенций</h2>
        <p class="muted small" style="margin:0">
          Схема роли — конфигурация с версиями: черновик → активная → архивная.
          Импорт создаёт черновик; активная версия меняется только явной активацией.
        </p>
      </div>
      <div class="toolbar-actions">
        <Button icon="pi pi-download" text rounded size="small" severity="secondary" aria-label="Скачать шаблон"
                v-tooltip.top="'Скачать пустой шаблон схемы'"
                :loading="busy" @click="downloadTemplate" />
        <FileUpload mode="basic" custom-upload choose-label="Выбрать файл схемы"
                    :accept="'.xlsx'" @select="onFileSelected" />
        <Button icon="pi pi-upload" text rounded size="small" aria-label="Загрузить схему"
                v-tooltip.top="'Импортировать заполненный шаблон схемы'"
                :disabled="!file" :loading="busy" @click="uploadSchema" />
      </div>
    </div>

    <AppTable :value="groups" data-key="key" v-model:expanded-rows="expandedRows" size="small">
      <Column expander style="width: 3rem" />
      <Column header="Тип">
        <template #body="{ data: g }">
          <Tag :value="g.type_code"
               :severity="g.type_code === 'hard' ? 'warn' : g.type_code === 'soft' ? 'info' : 'secondary'" />
        </template>
      </Column>
      <Column field="specialty" header="Роль" />
      <Column header="Активная версия">
        <template #body="{ data: g }">
          <template v-if="activeVersion(g)">
            <Tag :value="`v${activeVersion(g)!.version}`" severity="success" />
            <span class="muted small"> · пунктов {{ activeVersion(g)!.items_count }}</span>
          </template>
          <span v-else class="muted small">нет активной</span>
        </template>
      </Column>
      <Column header="Черновик">
        <template #body="{ data: g }">
          <Tag v-if="g.has_draft" value="есть черновик" severity="warn"
               data-testid="draft-badge" />
          <span v-else class="muted small">—</span>
        </template>
      </Column>
      <Column header="Версий всего">
        <template #body="{ data: g }">{{ g.versions.length }}</template>
      </Column>
      <Column header="Действия">
        <template #body="{ data: g }">
          <Button v-if="activeVersion(g)" icon="pi pi-file-export" text rounded size="small"
                  aria-label="Скачать текущую схему"
                  v-tooltip.top="'Выгрузить активную версию в формате импорта — правь и загружай обратно'"
                  :data-testid="`schema-export-${g.type_code}-${g.specialty}`"
                  @click="downloadActiveSchema(g)" />
        </template>
      </Column>
      <template #expansion="{ data: g }">
        <div class="versions-block">
          <AppTable :value="g.versions" size="small" class="versions-table"
                     :row-class="(v: SchemaVersion) => v.id === selectedId ? 'row-selected' : ''"
                     @row-click="selectVersion(g, $event.data)">
            <Column header="Версия">
              <template #body="{ data: v }"><b>v{{ v.version }}</b></template>
            </Column>
            <Column header="Статус">
              <template #body="{ data: v }">
                <Tag :value="statusLabel(v.status)" :severity="statusSeverity(v.status)"
                     data-testid="schema-status" />
              </template>
            </Column>
            <Column field="items_count" header="Пунктов" />
            <Column header="Создана">
              <template #body="{ data: v }">
                <span class="small">{{ v.created_at ? new Date(v.created_at).toLocaleString('ru') : '—' }}</span>
              </template>
            </Column>
            <Column header="Действия">
              <template #body="{ data: v }">
                <span class="acts">
                  <!-- реестр открыт у версии любого статуса: у активной — заменить
                       «требует замены» и дозначать ответственных; архивная — на чтение -->
                  <Button icon="pi pi-users" text rounded size="small"
                          aria-label="Ответственные"
                          v-tooltip.top="'Ответственные за оценку: назначение, перенос, чек-лист готовности'"
                          data-testid="version-assessors" @click.stop="openAssessors(g, v)" />
                  <!-- активация — только из «готова» (новая версия проходит
                       «Готова к активации» в диалоге ответственных); устаревшую и
                       архивную возвращают повторной активацией. Чек-лист проверяется
                       при каждой активации: неготовая версия — действие недоступно
                       с причиной (regression: ready-версия застревала без кнопки) -->
                  <Button v-if="v.status === 'ready'" icon="pi pi-check-circle" text rounded
                          size="small" severity="success" aria-label="Активировать"
                          :disabled="!v.ready" v-tooltip.top="activateHint(v)"
                          data-testid="version-activate" @click.stop="confirmActivate(g, v)" />
                  <Button v-if="['deprecated', 'archived'].includes(v.status)" icon="pi pi-undo" text rounded
                          size="small" severity="secondary" aria-label="Вернуть активной"
                          :disabled="!v.ready" v-tooltip.top="activateHint(v, true)"
                          data-testid="version-reactivate" @click.stop="confirmActivate(g, v)" />
                  <Button v-if="v.status === 'deprecated'" icon="pi pi-box" text rounded
                          size="small" severity="secondary" aria-label="В архив"
                          v-tooltip.top="'Перенести в архив (руками)'"
                          data-testid="version-archive" @click.stop="confirmArchive(v)" />
                  <Button v-if="v.status === 'draft'" icon="pi pi-trash" text rounded
                          size="small" severity="danger" aria-label="Удалить черновик"
                          v-tooltip.top="'Удалить черновик'"
                          data-testid="version-delete" @click.stop="confirmDelete(g, v)" />
                </span>
              </template>
            </Column>
          </AppTable>

          <!-- детали версии: пункты с описаниями по грейдам + демо для черновика -->
          <div v-if="selected && selectedGroup === g.key" class="version-detail">
            <h3 style="margin:12px 0 6px">
              Пункты версии v{{ selected.version }} — {{ g.specialty }}
              <Tag :value="statusLabel(selected.status)" :severity="statusSeverity(selected.status)" />
            </h3>
            <div class="items-list">
              <div v-for="it in versionItems" :key="it.id" class="item-row">
                <span class="item-name" v-tooltip.top="itemTip(it)">{{ it.name }}</span>
                <span v-if="it.category" class="muted small">{{ it.category }}</span>
              </div>
            </div>

            <template v-if="selected.status === 'draft'">
              <h3 style="margin:16px 0 4px">Предпросмотр примера заполнения</h3>
              <Message severity="warn" :sticky="true">
                <b>демо-данные</b> — автозаполнение для оценки схемы, не сохраняются как оценки.
                Схема ещё не опубликована.
              </Message>
              <div v-if="demo" class="demo-grid">
                <RadarChart :axis="demo.axis" :self="demo.self" :manager="demo.manager"
                            :norm="demo.norm" height="480px" />
                <div class="demo-table">
                  <div v-for="(name, i) in demo.axis" :key="name" class="demo-row">
                    <span class="item-name" v-tooltip.top="demoTip(i)">{{ name }}</span>
                    <span class="muted small">самооценка {{ demo.self[i] }} · рукля {{ demo.manager[i] }}</span>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>
      </template>
    </AppTable>

    <!-- реестр типов: вкладки профиля и валидация импорта строятся по нему (change 2) -->
    <h3 style="margin:18px 0 6px">Типы компетенций</h3>
    <p class="muted small" style="margin:0 0 6px">
      Реестр типов: вкладки профиля сотрудников и валидация импорта строятся по нему.
      Деактивация скрывает тип из интерфейсов, схемы и разметки сохраняются; удаление не предусмотрено.
    </p>
    <div style="margin-bottom:6px">
      <Button label="Добавить тип" icon="pi pi-plus" size="small" data-testid="type-create-btn"
              @click="openTypeCreate" />
    </div>
    <AppTable :value="registryTypes" size="small" data-testid="types-table" style="max-width: 720px">
      <Column field="code" header="Код" />
      <Column field="title" header="Название" />
      <Column field="order_no" header="Порядок" />
      <Column header="Статус">
        <template #body="{ data: t }">
          <Tag :value="t.is_active ? 'активен' : 'деактивирован'"
               :severity="t.is_active ? 'success' : 'secondary'" data-testid="type-status" />
        </template>
      </Column>
      <Column header="Действия">
        <template #body="{ data: t }">
          <Button icon="pi pi-pencil" text rounded size="small"
                  v-tooltip.top="'Править тип'"
                  :data-testid="`type-edit-${t.code}`" @click="openTypeEdit(t)" />
        </template>
      </Column>
    </AppTable>

    <!-- модалка предпросмотра импорта: дифф по парам из API + явный override -->
    <Dialog v-model:visible="previewVisible" modal header="Предпросмотр загрузки схемы"
            style="width: 720px">
      <p v-if="uploadPreview" class="muted small" style="margin-top:0">
        Распознано строк: {{ uploadPreview.rows_total }}. Применение создаст
        <b>черновики</b> изменившихся пар — активные матрицы не изменятся до активации.
      </p>
      <AppTable v-if="uploadPreview" :value="uploadPreview.pairs || []" size="small"
                 data-testid="upload-pairs">
        <Column header="Тип">
          <template #body="{ data: p }">
            <Tag :value="p.type_code"
                 :severity="p.type_code === 'hard' ? 'warn' : p.type_code === 'soft' ? 'info' : 'secondary'" />
          </template>
        </Column>
        <Column field="specialty" header="Роль" />
        <Column field="items_count" header="Пунктов" />
        <Column header="Статус">
          <template #body="{ data: p }">
            <Tag :value="pairStatusLabel(p.status)" :severity="pairStatusSeverity(p.status)"
                 :data-testid="`pair-status-${p.specialty}`" />
            <span v-if="p.status === 'changed' && p.diff" class="muted small diff-counts"
                  data-testid="pair-diff-counts">
              +{{ p.diff.added.length }} −{{ p.diff.removed.length }} ~{{ p.diff.changed.length }}
            </span>
          </template>
        </Column>
        <Column header="Итог">
          <template #body="{ data: p }">
            <span v-if="p.status === 'unchanged'" class="muted small">без изменений — версия не поднимется</span>
            <span v-else>черновик v{{ p.next_version }}</span>
          </template>
        </Column>
      </AppTable>
      <!-- структурные детали изменившихся пар: добавлено/удалено/изменено по пунктам -->
      <details v-for="p in changedPairs" :key="p.type_code + p.specialty"
               class="diff-details" :data-testid="`pair-diff-${p.specialty}`">
        <summary>{{ p.type_code }}: {{ p.specialty }}</summary>
        <p v-if="p.diff?.added.length" class="small" style="margin:4px 0">
          Добавлены: {{ p.diff.added.map((i) => diffItem(i)).join('; ') }}
        </p>
        <p v-if="p.diff?.removed.length" class="small" style="margin:4px 0">
          Удалены: {{ p.diff.removed.map((i) => diffItem(i)).join('; ') }}
        </p>
        <p v-for="c in p.diff?.changed || []" :key="c.name" class="small" style="margin:4px 0">
          Изменён «{{ diffItem(c) }}»: {{ c.changes.join('; ') }}
        </p>
      </details>
      <div v-if="hasUnchangedPairs" class="force-row" data-testid="force-row">
        <Checkbox v-model="forceUpload" :binary="true" input-id="force-upload" />
        <label for="force-upload" class="small">
          Создать версии и для неизменившихся пар (явный override администратора)
        </label>
      </div>
      <Message v-for="w in uploadPreview?.warnings || []" :key="w.specialty" severity="warn"
               :sticky="true" style="margin-top:8px">
        «{{ w.specialty }}» ({{ w.type_code }}): {{ w.warning }}
      </Message>
      <Message v-for="c in uploadPreview?.conflicts || []" :key="c.row" severity="error"
               :sticky="true" style="margin-top:8px">
        Строка {{ c.row }}: {{ c.error }} — строка пропущена
      </Message>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="previewVisible = false" />
        <Button label="Применить (создать черновики)" :loading="busy" data-testid="apply-import"
                @click="applyUpload" />
      </template>
    </Dialog>

    <!-- диалог создания/правки типа реестра -->
    <Dialog v-model:visible="typeDialogVisible" modal
            :header="typeIsNew ? 'Новый тип компетенций' : `Тип «${typeForm.code}»`"
            style="width: 480px">
      <div class="type-form">
        <label>Код (строчные латиница/цифры/дефис, неизменяем)
          <InputText v-model="typeForm.code" :disabled="!typeIsNew" data-testid="type-code-input" />
        </label>
        <label>Название (заголовок вкладки)
          <InputText v-model="typeForm.title" data-testid="type-title-input" />
        </label>
        <label>Порядок во вкладках
          <InputText v-model="typeOrderStr" type="number" data-testid="type-order-input" />
        </label>
        <label v-if="!typeIsNew" class="switch-row">
          <Checkbox v-model="typeForm.is_active" :binary="true" input-id="type-active" />
          Активен (деактивация скрывает тип, данные сохраняются)
        </label>
      </div>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="typeDialogVisible = false" />
        <Button :label="typeIsNew ? 'Создать' : 'Сохранить'" :loading="busy"
                data-testid="type-submit" @click="saveType" />
      </template>
    </Dialog>

    <!-- блокирующие ошибки импорта: персистентный список + файл ошибок (приёмка 12.11) -->
    <ImportErrorsDialog v-model:visible="importErrorsVisible"
                        :message="importErrors?.message || ''"
                        :errors="importErrors?.errors || []" />

    <!-- реестр ответственных за оценку + чек-лист готовности (change 4) -->
    <Dialog v-model:visible="assessorsVisible" modal
            :header="`Ответственные · ${assessorsGroup?.specialty || ''} · v${assessorsVersion?.version ?? ''}`"
            style="width: 720px" data-testid="assessors-dialog">
      <div v-if="readiness" class="assessors-body">
        <!-- архивная версия: бэк даёт 409 на assign/remove/copy — форму скрываем -->
        <div v-if="assessorsReadonly" class="muted small" data-testid="assessors-readonly-note">
          Архивная версия — ответственные доступны только для чтения
        </div>
        <!-- чек-лист готовности -->
        <div class="readiness-block" data-testid="readiness-checks">
          <b>Чек-лист готовности к активации</b>
          <div v-for="(ok, key) in readiness.checks" :key="key" class="check-row">
            <i class="pi" :class="ok ? 'pi-check-circle ok' : 'pi-times-circle bad'" />
            <span>{{ checkLabel(String(key)) }}</span>
          </div>
          <div class="muted small">
            Задания оценки получает первый способный — действующий, остальные —
            запасные; без назначенных по типу версия не активируется, а сессии
            сотрудникам не запускаются.
          </div>
        </div>
        <!-- назначение по типу (скрыто у архивной — только чтение) -->
        <div v-if="!assessorsReadonly" class="assign-row">
          <Select v-model="assessorsType" :options="readiness.types" size="small"
                  data-testid="assessors-type" class="grow" />
          <MultiSelect v-model="assessorsPick" :options="employeeOptions" size="small"
                       option-label="label" option-value="value" filter
                       placeholder="Добавить сотрудников" class="grow"
                       data-testid="assessors-pick" />
          <Button label="Назначить" size="small" :loading="assessorsBusy"
                  :disabled="!assessorsPick.length" data-testid="assessors-assign"
                  @click="assignPicked" />
        </div>
        <!-- список назначенных — порядок назначения (приоритет, design реш. D8):
             первый способный станет действующим в новых сессиях, остальные — запасные -->
        <AppTable :value="assessorRows" size="small">
          <Column header="№" style="width: 2.5rem">
            <template #body="{ data: a }">
              <span class="ord">{{ orderOf(a) }}.</span>
            </template>
          </Column>
          <Column header="Оценщик">
            <template #body="{ data: a }">
              {{ a.name }}
              <div v-if="actingId === a.employee_id" class="ord-role acting"
                   data-testid="assessor-acting">
                действующий в новых сессиях</div>
              <div v-else class="ord-role">запасной</div>
            </template>
          </Column>
          <Column field="email" header="Email" />
          <Column header="Статус">
            <template #body="{ data: a }">
              <Tag v-if="a.needs_replacement" value="требует замены" severity="danger"
                   v-tooltip.top="'Уволен/деактивирован — замените до активации'" />
              <!-- единое правило исполнителя: роль учётной записи не позволяет
                   оценивать этот тип — задания оценки ему не назначаются -->
              <Tag v-else-if="a.no_right" value="нет права разметки" severity="warn"
                   data-testid="assessor-no-right"
                   v-tooltip.top="'Роль учётной записи не позволяет оценивать этот тип: задания оценки ему не назначаются, сессии по типу не запускаются'" />
              <Tag v-else value="активен" severity="success" />
            </template>
          </Column>
          <Column header="">
            <template #body="{ data: a }">
              <Button v-if="!assessorsReadonly" icon="pi pi-ban" text rounded size="small" severity="danger"
                      aria-label="Убрать" v-tooltip.top="'Убрать из оценщиков'"
                      :disabled="assessorsBusy" @click="removeAssessorRow(a)" />
            </template>
          </Column>
        </AppTable>
        <div v-if="!assessorsReadonly" class="dialog-actions">
          <Button label="Скопировать с предыдущей версии" size="small" text
                  :loading="assessorsBusy" @click="copyFromPrevious" />
          <Button v-if="assessorsVersion?.status === 'draft'" label="Готова к активации"
                  size="small" severity="success" :disabled="!readiness.ready"
                  v-tooltip.top="readiness.ready ? '' : 'Закройте пункты чек-листа'"
                  data-testid="mark-ready" @click="markReady" />
        </div>
        <!-- результат правки реестра — строкой в самом окне (оно остаётся открытым):
             тосты поверх открытого окна складываются стопкой и перекрывают его шапку -->
        <Message v-if="registryNotice" :severity="registryNotice.severity" :closable="false"
                 data-testid="registry-notice">
          {{ registryNotice.text }}
        </Message>
      </div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import FileUpload from 'primevue/fileupload'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import RadarChart from './RadarChart.vue'
import { competenciesApi, competencyTypesApi, staffApi } from '../api/endpoints'
import ImportErrorsDialog from './ImportErrorsDialog.vue'
import type { ImportErrorRow } from './ImportErrorsDialog.vue'
import type { CompetencyTypeAllRow, RadarData, RegistryEffects, SchemasOverview, SchemaDiffPair, SchemaGroup, SchemaVersion } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { trackAction } from '../api/endpoints'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()

/** сотрудники для выбора оценщиков (лениво — при открытии реестра) */
const employeeOptions = ref<{ label: string; value: number }[]>([])

async function loadEmployeeOptions() {
  if (employeeOptions.value.length) return
  try {
    const rows = await staffApi.listEmployees()
    employeeOptions.value = rows.map((e: { id: number; full_name: string }) =>
      ({ label: e.full_name, value: e.id }))
  } catch { employeeOptions.value = [] }
}

const CHECK_LABELS: Record<string, string> = {
  items_imported: 'Пункты импортированы', norms_filled: 'Нормы заполнены',
  assessors_assigned: 'Ответственные назначены по типам',
  no_fired_assessors: 'Уволенных оценщиков нет',
}

/** подсказка действия активации: причина недоступности — незакрытые пункты чек-листа */
function activateHint(v: SchemaVersion, reactivate = false): string {
  const what = reactivate ? 'Вернуть активной' : 'Активировать версию'
  if (v.ready === false) {
    return `${what} недоступно: не закрыто — ${(v.failed_checks || [])
      .map((k) => (CHECK_LABELS[k] || k).toLowerCase()).join(', ')}`
  }
  return `${what}: прежняя активная уйдёт в устаревшие`
}

function checkLabel(key: string): string {
  return CHECK_LABELS[key] || key
}

const overview = ref<SchemasOverview | null>(null)
const registryTypes = ref<CompetencyTypeAllRow[]>([])
// при data-key PrimeVue ждёт объект-мапу { rowKey: rowData } (тип any[] в дататипах неточен)
const expandedRows = ref<any>({})
const selectedId = ref<number | null>(null)
const selectedGroup = ref<string | null>(null)
const versionItems = ref<MatrixItemRow[]>([])
const demo = ref<RadarData | null>(null)
const busy = ref(false)

type MatrixItemRow = Awaited<ReturnType<typeof competenciesApi.matrixItems>>[number]

type GroupRow = SchemaGroup & { key: string }
const groups = computed<GroupRow[]>(() =>
  (overview.value?.groups || []).map((g) => ({ ...g, key: `${g.type_code}|${g.specialty}` })))
const selected = computed(() => {
  for (const g of groups.value) {
    const v = g.versions.find((x) => x.id === selectedId.value)
    if (v) return v
  }
  return null
})

onMounted(load)

async function load() {
  try {
    overview.value = await competenciesApi.schemas()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось загрузить схемы', detail: errMsg(e), life: 8000 })
  }
  try {
    registryTypes.value = await competencyTypesApi.all()
  } catch { registryTypes.value = [] }
}

function activeVersion(g: SchemaGroup): SchemaVersion | undefined {
  return g.versions.find((v) => v.status === 'active')
}

function statusLabel(status: string): string {
  return ({ draft: 'черновик', ready: 'готова', active: 'активная',
            deprecated: 'устаревшая', archived: 'архивная' } as Record<string, string>)[status] || status
}
function statusSeverity(status: string): 'warn' | 'success' | 'secondary' | 'info' {
  return ({ draft: 'warn', ready: 'info', active: 'success',
            deprecated: 'secondary', archived: 'secondary' } as const)[status as 'draft'] || 'secondary'
}

async function selectVersion(g: GroupRow, v: SchemaVersion) {
  selectedGroup.value = g.key
  selectedId.value = v.id
  demo.value = null
  try {
    versionItems.value = await competenciesApi.matrixItems(v.id)
  } catch (e) {
    versionItems.value = []
    toast.add({ severity: 'error', summary: 'Не удалось загрузить пункты', detail: errMsg(e), life: 8000 })
  }
  if (v.status === 'draft') {
    try {
      demo.value = await competenciesApi.schemaDemo(v.id)
    } catch { /* демо недоступно — блок просто не покажется */ }
  }
}

function itemTip(it: Record<string, unknown>): string {
  const desc = it.level_descriptions as Record<string, string> | undefined
  if (!desc || !Object.keys(desc).length) return 'описания по грейдам не заданы'
  return Object.entries(desc).map(([g, t]) => `${g}: ${t}`).join('\n')
}
function demoTip(i: number): string {
  const it = versionItems.value[i]
  return it ? itemTip(it) : ''
}

async function downloadTemplate() {
  busy.value = true
  try {
    const blob = await competenciesApi.schemaTemplate()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'competency-schema-template.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось скачать шаблон', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- загрузка схемы: файл → предпросмотр с диффом → apply (с опциональным force) ---

const file = ref<File | null>(null)
const previewVisible = ref(false)
const uploadPreview = ref<Awaited<ReturnType<typeof competenciesApi.previewSchemaImport>> | null>(null)
/** явный override администратора: черновики и для неизменившихся пар */
const forceUpload = ref(false)

function onFileSelected(e: { files: File[] }) {
  file.value = e.files?.[0] || null
}

/** изменившиеся пары — для структурных деталей под таблицей */
const changedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).filter((p) => p.status === 'changed'))
const hasUnchangedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).some((p) => p.status === 'unchanged'))

function pairStatusLabel(s: SchemaDiffPair['status']): string {
  return ({ new: 'новая', changed: 'изменилось', unchanged: 'без изменений' } as const)[s]
}
function pairStatusSeverity(s: SchemaDiffPair['status']): 'info' | 'warn' | 'secondary' {
  return ({ new: 'info', changed: 'warn', unchanged: 'secondary' } as const)[s]
}
/** пункт диффа — «категория/имя» (категория может быть пустой) */
function diffItem(i: { category: string; name: string }): string {
  return i.category ? `${i.category}/${i.name}` : i.name
}

async function uploadSchema() {
  if (!file.value) return
  busy.value = true
  try {
    uploadPreview.value = await competenciesApi.previewSchemaImport(file.value)
    forceUpload.value = false
    previewVisible.value = true
  } catch (e) {
    showImportErrors(e, 'Ошибка разбора файла')
  } finally { busy.value = false }
}

/** Блокирующие ошибки импорта — персистентная модалка со списком + файл ошибок
 * (приёмка 12.11), не исчезающий тост. Строчный detail (словарные импорты) — текстом. */
const importErrorsVisible = ref(false)
const importErrors = ref<{ message: string; errors: ImportErrorRow[] } | null>(null)

function showImportErrors(e: unknown, fallbackSummary: string) {
  const detail = (e as { detail?: unknown })?.detail
  if (detail && typeof detail === 'object' && 'errors' in detail) {
    const d = detail as { message?: string; errors: ImportErrorRow[] }
    importErrors.value = { message: d.message || fallbackSummary, errors: d.errors || [] }
    importErrorsVisible.value = true
    return
  }
  toast.add({ severity: 'error', summary: fallbackSummary, detail: errMsg(e), life: 10000 })
}

async function applyUpload() {
  if (!uploadPreview.value) return
  busy.value = true
  try {
    await competenciesApi.applySchemaImport(uploadPreview.value.batch_id, forceUpload.value)
    trackAction('admin.competency-schemas', { action: 'apply-import', batch_id: uploadPreview.value.batch_id })
    toast.add({ severity: 'success',
                summary: 'Схемы загружены: созданы черновики. Активация — вручную в этом разделе.', life: 8000 })
    previewVisible.value = false
    file.value = null
    await load()
  } catch (e) {
    showImportErrors(e, 'Не удалось применить')
  } finally { busy.value = false }
}

/** «Скачать текущую схему» (приёмка 12.11): активная версия пары (тип, роль)
 * в формате импорта — правь и загружай обратно; повторный импорт без правок
 * не поднимает версию. */
async function downloadActiveSchema(g: GroupRow) {
  const v = activeVersion(g)
  if (!v) return
  busy.value = true
  try {
    const blob = await competenciesApi.schemaExport(v.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schema-${g.type_code}-${g.specialty}-v${v.version}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
    trackAction('admin.competency-schemas', { action: 'export-schema', matrix_id: v.id })
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось выгрузить схему', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- реестр типов: создание/правка/деактивация ---

const typeDialogVisible = ref(false)
const typeIsNew = ref(true)
const typeWasActive = ref(true)
const typeForm = ref<CompetencyTypeAllRow>({ code: '', title: '', order_no: 0, is_active: true })
/** InputText держит строку — число разбираем на запись */
const typeOrderStr = computed({
  get: () => String(typeForm.value.order_no),
  set: (v: string) => { typeForm.value.order_no = Number(v) || 0 },
})

function openTypeCreate() {
  typeIsNew.value = true
  typeForm.value = { code: '', title: '', order_no: (registryTypes.value.length + 1) * 10, is_active: true }
  typeDialogVisible.value = true
}
function openTypeEdit(t: CompetencyTypeAllRow) {
  typeIsNew.value = false
  typeWasActive.value = t.is_active
  typeForm.value = { ...t }
  typeDialogVisible.value = true
}

async function saveType() {
  busy.value = true
  try {
    if (typeIsNew.value) {
      await competencyTypesApi.create({
        code: typeForm.value.code, title: typeForm.value.title, order_no: typeForm.value.order_no,
      })
      toast.add({ severity: 'success', summary: `Тип «${typeForm.value.code}» создан`, life: 4000 })
    } else {
      if (typeWasActive.value && !typeForm.value.is_active) {
        const ok = await confirmDialog.ask({
          header: `Деактивировать тип «${typeForm.value.code}»?`,
          message: 'Вкладка типа скроется из профилей; схемы, разметки и история сохранятся.',
          okLabel: 'Деактивировать', danger: true,
        })
        if (ok === null) return
      }
      await competencyTypesApi.patch(typeForm.value.code, {
        title: typeForm.value.title, order_no: typeForm.value.order_no,
        is_active: typeForm.value.is_active,
      })
      toast.add({ severity: 'success', summary: 'Тип сохранён', life: 4000 })
    }
    trackAction('admin.competency-types', { action: typeIsNew.value ? 'create' : 'update', code: typeForm.value.code })
    typeDialogVisible.value = false
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось сохранить тип', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- активация и удаление черновика (модалки подтверждений) ---

async function confirmActivate(g: GroupRow, v: SchemaVersion) {
  const active = activeVersion(g)
  // незавершённые задания скоупа — до подтверждения (число — из чек-листа
  // готовности; ошибку уже показал endpoints): открытая сессия остаётся на
  // снапшоте прежней версии, по новой идут новые запуски
  let unfinished: number
  try {
    unfinished = (await competenciesApi.schemaReadiness(v.id)).unfinished_assignments
  } catch { return }
  const ok = await confirmDialog.ask({
    header: `Активировать схему «${g.specialty}» (${g.type_code})?`,
    message:
      'Заполнение перейдёт на эту версию; прежняя активная уйдёт в устаревшие, история сохранится.\n\n'
      + `Активировать версию: v${v.version}\n`
      + `Сейчас активна: ${active ? `v${active.version}` : 'нет'}\n`
      + (unfinished
        ? `Незавершённых заданий по схеме: ${unfinished} — останутся открытыми по прежней версии и будут закрываться по ней; новые запуски — по новой версии\n`
        : 'Незавершённых заданий по схеме нет\n')
      + 'Автозапуск переоценки при активации отключён — запускайте вручную',
    okLabel: 'Активировать',
  })
  if (ok === null) return
  try {
    await competenciesApi.activateSchema(v.id)
    trackAction('admin.competency-schemas', { action: 'activate', matrix_id: v.id })
    toast.add({ severity: 'success', summary: `Версия v${v.version} активна`, life: 4000 })
    selectedId.value = null
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось активировать', detail: errMsg(e), life: 8000 })
  }
}

async function confirmArchive(v: SchemaVersion) {
  const ok = await confirmDialog.ask({
    header: `Перенести v${v.version} в архив?`,
    message: `Версия: v${v.version} (устаревшая)\nАрхивная версия неизменяема; вернуть можно повторной активацией.`,
    okLabel: 'В архив',
  })
  if (ok === null) return
  try {
    await competenciesApi.archiveSchema(v.id)
    toast.add({ severity: 'success', summary: `Версия v${v.version} в архиве`, life: 4000 })
    await load()
  } catch { /* raise уже показал ошибку */ }
}

// --- реестр ответственных за оценку (change 4) ---

type Readiness = Awaited<ReturnType<typeof competenciesApi.schemaReadiness>>

const assessorsVisible = ref(false)
const assessorsVersion = ref<SchemaVersion | null>(null)
const assessorsGroup = ref<GroupRow | null>(null)
const readiness = ref<Readiness | null>(null)
const assessorsBusy = ref(false)
const assessorsType = ref('')
const assessorsPick = ref<number[]>([])
/** архивная версия — реестр только на чтение (бэк даёт 409 на изменения) */
const assessorsReadonly = computed(() => assessorsVersion.value?.status === 'archived')

function openAssessors(g: GroupRow, v: SchemaVersion) {
  assessorsGroup.value = g
  assessorsVersion.value = v
  assessorsVisible.value = true
  // в диалоге — только загруженное: чек-лист и тип прежней версии не показываются
  readiness.value = null
  assessorsType.value = ''
  registryNotice.value = null
  void loadReadiness(v.id)
  void loadEmployeeOptions()
}

/** строки списка типа — в порядке назначения (сортировка реестра — бэк, D8) */
const assessorRows = computed(() => readiness.value?.assessors[assessorsType.value] || [])
function orderOf(a: { employee_id: number }): number {
  return assessorRows.value.findIndex((x) => x.employee_id === a.employee_id) + 1
}
/** действующий в новых сессиях — первый способный (задания уходят ему; неспособный
 *  первый в запуске отфильтровывается) */
const actingId = computed(() =>
  assessorRows.value.find((a) => !a.needs_replacement && !a.no_right)?.employee_id)

async function loadReadiness(matrixId: number) {
  const data = await competenciesApi.schemaReadiness(matrixId)
  readiness.value = data
  // тип оценщика — из загруженного чек-листа: другой версии там нет (пустой
  // селектор и «Нет данных» при первом открытии после иной версии)
  if (data.types.length && !data.types.includes(assessorsType.value)) {
    assessorsType.value = data.types[0]
  }
}

async function refreshAssessors() {
  if (assessorsVersion.value) await loadReadiness(assessorsVersion.value.id)
}

/** результат правки реестра — строкой в самом (открытом) окне, без тостов:
 *  тосты поверх окна складываются стопкой и перекрывают его шапку */
const registryNotice = ref<{ severity: 'success' | 'info' | 'warn'; text: string } | null>(null)
// следствие относится к типу, который правили: при смене типа строка сбрасывается
watch(assessorsType, () => { registryNotice.value = null })

/** Последствия правки реестра для открытых сессий — по следствию из ответа
 *  (id, имена — из списка сотрудников): где сменился действующий, кому вошли
 *  запасные; ничего не поменялось — сказать это явно (заказчик 11.12: правка
 *  реестра выглядела так, будто в системе ничего не произошло). Сменившийся
 *  действующий — предупреждением: задания пересозданы. */
function showEffects(r: RegistryEffects): void {
  registryNotice.value = {
    severity: r.acting_changed.length ? 'warn' : 'info',
    text: effectsText(r),
  }
}

function effectsText(r: RegistryEffects): string {
  const name = (id: number | null) =>
    employeeOptions.value.find((o) => o.value === id)?.label || (id ? `#${id}` : '—')
  if (r.acting_changed.length) {
    return 'Действующий сменился: ' + r.acting_changed.map((c) =>
      `сессия #${c.session_id} (${name(c.employee_id)}), ${c.type_code}: `
      + `${name(c.former_employee_id)} → ${name(c.acting_employee_id)}`).join('; ')
      + '. Задания пересозданы, уведомления отправлены.'
  }
  return r.spares_added
    ? 'Действующие не менялись: новые ответственные вошли запасными '
      + `(открытых сессий: ${r.spares_added}).`
    : 'Действующие на открытых сессиях не менялись.'
}

async function assignPicked() {
  if (!assessorsVersion.value || !assessorsPick.value.length) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.assignAssessors(assessorsVersion.value.id,
      assessorsType.value, assessorsPick.value)
    assessorsPick.value = []
    // окно остаётся открытым: результат виден сразу, без повторного открытия
    // (заказчик 11.12); список и чек-лист перечитаны на месте
    await refreshAssessors()
    await load()
    showEffects(r)
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function removeAssessorRow(a: { employee_id: number; name: string;
  needs_replacement?: boolean; no_right?: boolean }) {
  if (!assessorsVersion.value) return
  // последствия до нажатия — по месту в списке: действующий (первый способный),
  // неспособный (на открытых сессиях может числиться действующим «под угрозой»
  // срыва — живой показ 11.12 это поймал) или запасной
  const effect = actingId.value === a.employee_id
    ? 'Он действующий: на открытых сессиях этой версии действующим станет следующий '
      + 'способный ответственный. Его задание отменится, новому будут созданы задание '
      + 'и уведомление, ему уйдёт уведомление о переназначении.'
    : a.needs_replacement || a.no_right
      ? 'Он не может оценивать этот тип. Если на открытых сессиях он числится '
        + 'действующим (сторона «под угрозой срыва»), после удаления действующим '
        + 'станет следующий способный — ему будут созданы задание и уведомление.'
      : 'Он запасной: заданий нет, действующие на открытых сессиях не меняются.'
  // подтверждение модалкой с объектом действия («Кого»)
  const ok = await confirmDialog.ask({
    header: 'Убрать из оценщиков',
    message: `Кого: ${a.name}\nТип: ${assessorsType.value}, версия v${assessorsVersion.value.version}\n\n`
      + effect + '\nПодтверждённые им стороны не меняются.',
    okLabel: 'Убрать', danger: true,
  })
  if (ok === null) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.removeAssessor(assessorsVersion.value.id,
      assessorsType.value, a.employee_id)
    await refreshAssessors()
    await load()
    showEffects(r)
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function copyFromPrevious() {
  if (!assessorsVersion.value || !assessorsGroup.value) return
  const prev = assessorsGroup.value.versions
    .filter((v) => v.id !== assessorsVersion.value?.id)
    .sort((a, b) => b.version - a.version)[0]
  if (!prev) {
    registryNotice.value = { severity: 'warn', text: 'Предыдущей версии нет' }
    return
  }
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.copyAssessors(assessorsVersion.value.id, prev.id)
    // окно остаётся открытым — перенесённый список виден на месте
    await refreshAssessors()
    // «0» — не успех: объясняем, почему ничего не перенесено
    if (r.copied > 0) {
      // по перечитанному списку версии — сколько перенесённых не способны работать
      const fired = Object.values(readiness.value?.assessors || {}).flat()
        .filter((a) => a.needs_replacement).length
      registryNotice.value = { severity: 'success',
        text: `Скопировано ответственных: ${r.copied}`
          + (fired ? `. Требует замены (деактивированы): ${fired}` : '') }
      await load()
    } else if (r.already > 0) {
      registryNotice.value = { severity: 'info',
        text: `Уже скопировано: все ответственные предыдущей версии (${r.already}) уже перенесены` }
    } else {
      registryNotice.value = { severity: 'warn',
        text: 'Нечего копировать: в предыдущей версии нет назначенных ответственных — назначите вручную' }
    }
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function markReady() {
  if (!assessorsVersion.value) return
  assessorsBusy.value = true
  try {
    await competenciesApi.markSchemaReady(assessorsVersion.value.id)
    toast.add({ severity: 'success', summary: 'Версия готова к активации', life: 4000 })
    // целевое действие выполнено — окно закрывается, «Активировать» уже на месте
    assessorsVisible.value = false
    await load()
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function confirmDelete(g: GroupRow, v: SchemaVersion) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик схемы «${g.specialty}» (${g.type_code})?`,
    message: `Роль: ${g.specialty} (${g.type_code})\nУдалить черновик: v${v.version} (${v.items_count} пунктов)\n\n`
      + 'Черновик можно перезалить повторным импортом; опубликованные версии затронуты не будут.',
    okLabel: 'Удалить черновик',
    danger: true,
  })
  if (ok === null) return
  try {
    await competenciesApi.deleteSchemaDraft(v.id)
    trackAction('admin.competency-schemas', { action: 'delete-draft', matrix_id: v.id })
    toast.add({ severity: 'success', summary: `Черновик v${v.version} удалён`, life: 4000 })
    if (selectedId.value === v.id) selectedId.value = null
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось удалить', detail: errMsg(e), life: 8000 })
  }
}
</script>

<style scoped>
.schemas-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.versions-block { padding: 4px 8px 8px; }
.versions-table { margin-bottom: 6px; }
.acts { display: flex; gap: 8px; }
.items-list { max-width: 720px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px; }
.item-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
.item-name { max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.demo-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; margin-top: 8px; }
.demo-table { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px; align-self: start; }
.demo-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
.without-list { display: flex; flex-wrap: wrap; gap: 8px; }
.diff-counts { margin-left: 6px; }
.diff-details { margin: 6px 0; font-size: 0.85rem; }
.diff-details summary { cursor: pointer; color: #2563eb; }
.force-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.type-form { display: flex; flex-direction: column; gap: 10px; }
.type-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.type-form .switch-row { flex-direction: row; align-items: center; }
.assessors-body { display: flex; flex-direction: column; gap: 12px; }
.readiness-block { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px;
  display: flex; flex-direction: column; gap: 4px; }
.check-row { display: flex; gap: 8px; align-items: center; }
.check-row .ok { color: #16a34a; }
.check-row .bad { color: #dc2626; }
.assign-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.assign-row .grow { flex: 1; min-width: 180px; }
.ord { color: #64748b; }
.ord-role { font-size: 0.78rem; color: #64748b; }
.ord-role.acting { color: #0f172a; font-weight: 600; }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; }
.small { font-size: 0.78rem; }
:deep(.row-selected) { background: #eff6ff !important; }
@media (max-width: 900px) { .demo-grid { grid-template-columns: 1fr; } }
</style>

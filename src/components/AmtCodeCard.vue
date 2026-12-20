<template>
  <!-- Карточка должности АМТ (/admin/amt/:id, change position-dictionaries): код и
       направление, краткое и полное описание (правятся диалогом), уровни должности —
       по каждой должности свои (лист «Справочник» файла). Расшифровка уровня (тип,
       комментарий, пример) — общий глоссарий amt_levels: действие есть у каждой строки —
       «Расшифровка» у уровня со строкой глоссария, «Добавить расшифровку» — без неё
       (приёмка 20.12). Перекрёстная ссылка (приёмка 20.12): должности со ставками этого
       кода — по зарплатному праву, сумм вилки в строке нет -->
  <div class="amt-card" data-testid="amt-card">
    <p v-if="loading" class="muted small">Должность загружается…</p>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="amt-card-error">
      Должность #{{ codeId }} не загрузилась.
    </Message>
    <Message v-else-if="!code" severity="info" :closable="false" data-testid="amt-not-found">
      Должность #{{ codeId }} не найдена — возможно, файл-справочник загружался без неё.
    </Message>
    <template v-else>
      <h2 style="margin:0" data-testid="amt-card-title">{{ code.code }} · {{ code.activity }}</h2>
      <div class="desc">
        <p v-if="code.description_short" class="short" data-testid="amt-card-short">
          {{ code.description_short }}
        </p>
        <p v-if="code.description" class="muted small" data-testid="amt-card-description">
          {{ code.description }}
        </p>
        <p v-if="!code.description_short && !code.description" class="muted small">
          Описания нет — заполните файлом-справочником или правьте здесь.
        </p>
        <Button v-if="auth.can('ROLE_C_IMPORT')" icon="pi pi-pencil" label="Изменить описание"
                text size="small" severity="secondary" aria-label="Изменить описание"
                v-tooltip.top="'Изменить описание'" data-testid="amt-card-edit" @click="editCode" />
      </div>

      <!-- обратная ссылка из карточки должности АМТ: ставки читаются GET /staff/amt/bands?amt_code=
           только по зарплатным правам — блок рендерится по праву; вторая таблица
           запрещена («раздел — одна таблица»), поэтому строкой ссылок -->
      <p v-if="canSalary" class="bands-note" data-testid="amt-card-bands">
        <b>Должности со ставками этого кода:</b>
        <template v-if="bandPositions.length">
          <span v-for="(p, i) in bandPositions" :key="p.name" class="band-position">
            <RouterLink v-if="p.id" :to="`/admin/positions/${p.id}`" class="ulink"
                        :data-testid="`amt-band-position-${p.id}`">{{ p.name }}</RouterLink>
            <span v-else>{{ p.name }}</span>
            <span class="muted small"> — грейды {{ p.grades }}</span><span v-if="i < bandPositions.length - 1">;</span>
          </span>
        </template>
        <span v-else data-testid="amt-card-no-bands">Ставок с этим кодом нет</span>
      </p>

      <section class="journal levels">
        <div class="journal-head">
          <div>
            <h3 class="journal-title">Уровни должности</h3>
            <p class="muted small journal-note">
              Название и описание уровня — по этой должности (файл-справочник, лист
              «Справочник»); расшифровка (тип, комментарий, пример) — общая по коду уровня.
            </p>
          </div>
        </div>
        <AppTable :value="levelRows" size="small" row-key="id" :rows="50"
                  table-testid="amt-levels" empty-text="Уровней у должности нет — их приносит файл-справочник">
          <!-- фильтры — в блоке фильтров своей таблицы (Т2, Т3): текст — поиск,
               перечислимое (тип расшифровки) — выбор значений, show-clear = все -->
          <template #filters>
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="levelQ" placeholder="Поиск: уровень, название, описание" size="small"
                         class="w100" data-testid="filter-amt-level-q" />
            </span>
            <Select v-model="levelKind" :options="glossaryKinds" placeholder="Тип" size="small"
                    show-clear class="f-field" data-testid="filter-amt-level-kind" />
          </template>
          <Column field="level_code" header="Уровень" sortable style="width: 110px" />
          <Column field="level_title" header="Название" sortable style="min-width: 200px" />
          <Column field="description" header="Описание" style="min-width: 300px" />
          <Column field="kind" header="Тип" sortable style="width: 130px">
            <template #body="{ data: l }">
              <span v-if="l.kind">{{ l.kind }}</span>
              <span v-else class="muted">—</span>
            </template>
          </Column>
          <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 96px">
            <template #body="{ data: l }">
              <!-- расшифровка — правка глоссария: она есть не у каждого кода уровня;
                   у каждой строки ровно одно действие (приёмка 20.12) -->
              <Button v-if="glossary(l.level_code)" icon="pi pi-pencil" text rounded size="small"
                      severity="secondary" aria-label="Расшифровка"
                      v-tooltip.top="'Расшифровка уровня: тип, комментарий, пример'"
                      :data-testid="`amt-level-edit-${l.id}`" @click="editLevel(l)" />
              <Button v-else icon="pi pi-plus" text rounded size="small" severity="secondary"
                      aria-label="Добавить расшифровку"
                      v-tooltip.top="'Добавить расшифровку уровня: тип, название, комментарий, пример'"
                      :data-testid="`amt-level-add-${l.id}`" @click="addLevel(l)" />
            </template>
          </Column>
        </AppTable>
      </section>

      <AmtCodeDialog v-model:visible="codeDialogVisible" :code="code" @saved="load" />
      <AmtLevelDialog v-model:visible="levelDialogVisible" :level="editedLevel" :add-code="addedCode"
                      :kinds="glossaryKinds" @saved="load" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppTable from './AppTable.vue'
import AmtCodeDialog from './AmtCodeDialog.vue'
import AmtLevelDialog from './AmtLevelDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import {
  amtApi, positionsApi, type AmtCodeLevelOut, type AmtCodeOut, type AmtLevelOut,
} from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { usePageLabel } from '../composables/usePageLabel'

const props = defineProps<{ codeId: number }>()

const auth = useAuth()
const pageLabel = usePageLabel()

const code = ref<AmtCodeOut | null>(null)
const glossaryLevels = ref<AmtLevelOut[]>([])
const loading = ref(false)
const failed = ref(false)

/** ставки этого кода АМТ — запрашиваются только при зарплатном праве (права
 *  эндпоинта /staff/amt/bands); блок ссылок рендерится по праву, не по исходу запроса */
const canSalary = computed(() =>
  auth.canAny('ROLE_V_AMT_BANDS', 'ROLE_V_SALARY_ANY', 'ROLE_V_SALARY_SUBORDINATE'))
const codeBands = ref<{ position_name: string; grade: string }[]>([])
/** внутренние должности: id по названию — для ссылок из строки «Должности со ставками» */
const positions = ref<{ id: number; name: string }[]>([])

const codeDialogVisible = ref(false)
const levelDialogVisible = ref(false)
const editedLevel = ref<AmtLevelOut | null>(null)
/** код уровня, для которого создаётся расшифровка (режим добавления) */
const addedCode = ref<string | null>(null)

/** строка общего глоссария по коду уровня — её правит «Расшифровка» */
function glossary(levelCode: string): AmtLevelOut | null {
  return glossaryLevels.value.find((l) => l.code === levelCode) ?? null
}

/** типы существующих расшифровок — варианты Select'ов: фильтра таблицы уровней (Т2)
 *  и режима добавления в диалоге расшифровки */
const glossaryKinds = computed(() =>
  [...new Set(glossaryLevels.value.map((l) => l.kind))])

/** фильтры уровней — в блоке фильтров своей таблицы (Т2, Т3): поиск по названию,
 *  тип — по строке глоссария кода уровня; тип нужен колонкой, иначе фильтр нечитаем */
const levelQ = ref('')
const levelKind = ref<string | null>(null)
const levelRows = computed(() => (code.value?.levels ?? [])
  .map((l) => ({ ...l, kind: glossary(l.level_code)?.kind ?? '' }))
  // поиск — по всем текстовым колонкам (Т2): код уровня, название, описание
  .filter((l) => {
    const needle = levelQ.value.trim().toLowerCase()
    return (!needle || l.level_code.toLowerCase().includes(needle)
                    || l.level_title.toLowerCase().includes(needle)
                    || l.description.toLowerCase().includes(needle))
      && (!levelKind.value || l.kind === levelKind.value)
  }))

/** должности со ставками этого кода: название-ссылка и грейды (без сумм вилки) */
const bandPositions = computed(() => {
  const byName = new Map<string, Set<string>>()
  for (const b of codeBands.value) {
    const grades = byName.get(b.position_name) ?? new Set<string>()
    grades.add(b.grade)
    byName.set(b.position_name, grades)
  }
  return [...byName].map(([name, grades]) => ({
    id: positions.value.find((p) => p.name === name)?.id ?? null,
    name,
    grades: [...grades].join(', '),
  })).sort((a, b) => a.name.localeCompare(b.name))
})

async function load() {
  loading.value = true
  failed.value = false
  try {
    const [all, levels] = await Promise.all([amtApi.codes(), amtApi.levels()])
    code.value = all.find((c) => c.id === props.codeId) ?? null
    glossaryLevels.value = levels
    if (code.value) {
      pageLabel.set(`${code.value.code} — ${code.value.activity}`)
      await loadBands()
    }
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

/** ставки кода — обратная ссылка; нет зарплатного права — запросов нет (иначе 403-тост
 *  на каждом входе), блок и не рендерится. Названия должностей переводятся в ссылки
 *  по справочнику внутренних должностей (он доступен всем аутентифицированным) */
async function loadBands() {
  if (!code.value || !canSalary.value) return
  const [bands, allPositions] = await Promise.all([
    amtApi.bands(undefined, code.value.code),
    positionsApi.list(),
  ])
  codeBands.value = bands
  positions.value = allPositions
}

function editCode() {
  codeDialogVisible.value = true
}

function editLevel(l: AmtCodeLevelOut) {
  const row = glossary(l.level_code)
  if (row) {
    editedLevel.value = row
    addedCode.value = null
    levelDialogVisible.value = true
  }
}

function addLevel(l: AmtCodeLevelOut) {
  editedLevel.value = null
  addedCode.value = l.level_code
  levelDialogVisible.value = true
}

onMounted(load)
</script>

<style scoped>
.amt-card { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.amt-card h2 { font-size: 1.3rem; }
.levels { width: 100%; }
.desc { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; max-width: 860px; }
.desc .short { margin: 0; }
.desc p { margin: 0; }
.bands-note { margin: 0; font-size: 0.85rem; display: flex; flex-wrap: wrap; gap: 2px 6px;
  align-items: baseline; }
.bands-note .band-position { white-space: nowrap; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

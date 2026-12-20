<template>
  <!-- Карточка должности АМТ (/admin/amt/:id, change position-dictionaries): код и
       направление, краткое и полное описание (правятся диалогом), уровни должности —
       по каждой должности свои (лист «Справочник» файла). Расшифровка уровня (тип,
       комментарий, пример) — общий глоссарий amt_levels: действие только у уровня,
       для которого строка в глоссарии есть -->
  <div class="amt-card" data-testid="amt-card">
    <!-- стрелка с подписью (openspec ui-rules-guard): возврат называет место, куда ведёт -->
    <Button icon="pi pi-arrow-left" label="К должностям АМТ" text rounded size="small"
            aria-label="К должностям АМТ" v-tooltip.top="'К должностям АМТ'"
            data-testid="amt-back" @click="back" />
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
        <AppTable :value="code.levels" size="small" row-key="id" :rows="50"
                  table-testid="amt-levels" empty-text="Уровней у должности нет — их приносит файл-справочник">
          <Column field="level_code" header="Уровень" sortable style="width: 110px" />
          <Column field="level_title" header="Название" sortable style="min-width: 200px" />
          <Column field="description" header="Описание" style="min-width: 380px" />
          <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 96px">
            <template #body="{ data: l }">
              <!-- расшифровка — правка глоссария: она есть не у каждого кода уровня -->
              <Button v-if="glossary(l.level_code)" icon="pi pi-pencil" text rounded size="small"
                      severity="secondary" aria-label="Расшифровка"
                      v-tooltip.top="'Расшифровка уровня: тип, комментарий, пример'"
                      :data-testid="`amt-level-edit-${l.id}`" @click="editLevel(l)" />
            </template>
          </Column>
        </AppTable>
      </section>

      <AmtCodeDialog v-model:visible="codeDialogVisible" :code="code" @saved="load" />
      <AmtLevelDialog v-model:visible="levelDialogVisible" :level="editedLevel" @saved="load" />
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
import Message from 'primevue/message'
import { amtApi, type AmtCodeLevelOut, type AmtCodeOut, type AmtLevelOut } from '../api/endpoints'
import { useBack } from '../composables/useBack'
import { useAuth } from '../stores/auth'

const props = defineProps<{ codeId: number }>()

const auth = useAuth()
/** «откуда ушёл — туда и пришёл»: из списка — назад по истории, иначе — к списку */
const back = useBack('/admin/amt')

const code = ref<AmtCodeOut | null>(null)
const glossaryLevels = ref<AmtLevelOut[]>([])
const loading = ref(false)
const failed = ref(false)

const codeDialogVisible = ref(false)
const levelDialogVisible = ref(false)
const editedLevel = ref<AmtLevelOut | null>(null)

/** строка общего глоссария по коду уровня — её правит «Расшифровка» */
function glossary(levelCode: string): AmtLevelOut | null {
  return glossaryLevels.value.find((l) => l.code === levelCode) ?? null
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    const [all, levels] = await Promise.all([amtApi.codes(), amtApi.levels()])
    code.value = all.find((c) => c.id === props.codeId) ?? null
    glossaryLevels.value = levels
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

function editCode() {
  codeDialogVisible.value = true
}

function editLevel(l: AmtCodeLevelOut) {
  const row = glossary(l.level_code)
  if (row) {
    editedLevel.value = row
    levelDialogVisible.value = true
  }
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
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

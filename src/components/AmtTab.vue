<template>
  <!-- Раздел «Должности АМТ» (change position-dictionaries): внешняя рамка должностей
       (АМТ) — на неё опираются ставки внутренних должностей. Заполняется файлом-справочником
       на «Импорте данных» (направление «Справочник должностей АМТ»), здесь правятся
       описания. Код — сущность: список → карточка (/admin/amt/:id) с уровнями.
       Панель — единый вид журналов; список — целиком в памяти -->
  <AmtCodeCard v-if="codeId" :code-id="codeId" />
  <section v-else class="journal" data-testid="amt">
    <!-- название раздела — h1 страницы (AdminView): дубля в панели нет (02-TABLES §«Журналы») -->
    <div class="journal-head">
      <div>
        <p class="muted small journal-note">
          Внешняя рамка должностей (АМТ) — на неё опираются ставки внутренних должностей.
          Заполняется файлом-справочником на странице
          <router-link class="ulink" to="/imports/amt" data-testid="amt-import-link">
            «Импорт данных» → «Справочник должностей АМТ»</router-link>,
          здесь правятся описания.
        </p>
      </div>
    </div>
    <Message v-if="failed" severity="error" :closable="false" data-testid="amt-error">
      Справочник не загрузился — <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <AppTable v-else attention-exempt="справочник: должности АМТ — кадровый справочник, у строки нет «закрыто»"
              :value="rows" size="small" row-key="id" :loading="loading" :rows="50"
              table-testid="amt-table" empty-text="Должностей АМТ с такими фильтрами нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: код, направление, описание" size="small"
                     class="w100" data-testid="filter-amt-q" />
        </span>
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="amt-refresh"
                @click="load" />
      </template>
      <Column field="code" header="Код" sortable style="width: 130px">
        <template #body="{ data: c }">
          <!-- код — имя должности АМТ: ссылка на карточку; строка таблицы не кнопка -->
          <button type="button" class="ulink" :data-testid="`amt-open-${c.id}`"
                  @click="open(c.id)">{{ c.code }}</button>
        </template>
      </Column>
      <Column field="activity" header="Направление" sortable style="min-width: 260px" />
      <Column field="description_short" header="Краткое описание" style="min-width: 280px">
        <template #body="{ data: c }">{{ c.description_short || '—' }}</template>
      </Column>
      <!-- число-ссылка на отфильтрованный список (Т5, Н5): «Должности» с фильтром АМТ
           в адресе — селект «Должность АМТ» там предвыбран, снимается крестиком -->
      <Column field="positions" header="Должностей" sortable style="width: 130px">
        <template #body="{ data: c }">
          <router-link class="ulink" :to="`/admin/positions?amt=${c.id}`"
                       :data-testid="`amt-positions-${c.id}`">{{ c.positions ?? 0 }}</router-link>
        </template>
      </Column>
      <Column header="Уровней" sortable sort-field="levels.length" style="width: 110px">
        <template #body="{ data: c }">{{ c.levels.length }}</template>
      </Column>
      <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 64px">
        <template #body="{ data: c }">
          <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                  aria-label="Изменить" v-tooltip.top="'Изменить описание'"
                  :data-testid="`amt-code-edit-${c.id}`" @click="edit(c)" />
        </template>
      </Column>
    </AppTable>

    <AmtCodeDialog v-model:visible="codeDialogVisible" :code="editedCode" @saved="load" />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import AmtCodeCard from './AmtCodeCard.vue'
import AmtCodeDialog from './AmtCodeDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import { amtApi, type AmtCodeOut } from '../api/endpoints'
import { useAuth } from '../stores/auth'

const props = defineProps<{ codeId?: number }>()

const route = useRoute()
const router = useRouter()
const auth = useAuth()

const codes = ref<AmtCodeOut[]>([])
const loading = ref(false)
const failed = ref(false)
const q = ref('')
const codeDialogVisible = ref(false)
const editedCode = ref<AmtCodeOut | null>(null)

const rows = computed(() => codes.value.filter((c) => {
  const needle = q.value.trim().toLowerCase()
  return !needle || c.code.toLowerCase().includes(needle)
    || c.activity.toLowerCase().includes(needle)
    || (c.description_short || '').toLowerCase().includes(needle)
}))

function open(id: number) { void router.push(`/admin/amt/${id}`) }

function edit(c: AmtCodeOut) {
  editedCode.value = c
  codeDialogVisible.value = true
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    codes.value = await amtApi.codes()
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  } finally {
    loading.value = false
  }
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// кода перечитывает список, фильтры — на месте
watch(() => route.path, (path) => {
  if (path === '/admin/amt') void load()
})

// смонтированы и в режиме карточки (codeId) — список тогда читает карточка сама
onMounted(() => { if (!props.codeId) void load() })
</script>

<style scoped>
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left;
  color: var(--t-primary); text-decoration: none; }
a.ulink { color: var(--t-primary); }
.ulink:hover { text-decoration: underline; }
</style>

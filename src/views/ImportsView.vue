<template>
  <!-- Импорт данных (change external-hr-events, доработка 20.12): перечень направлений —
       «одно направление — одна страница»: у каждого своя страница с шаблоном, загрузкой,
       черновиками и историей пакетов (мастер импорта). Хаб отвечает на вопрос «где мой
       черновик»: черновики и последний пакет видны отсюда -->
  <div class="page">
    <h1>Импорт данных</h1>
    <p class="muted lead" data-testid="imports-lead">
      Выберите направление. Файл проверяется и открывается мастером: проверка → настройки →
      что изменится → применение. Загрузка ничего не меняет; пакет применяется только целиком
      и не откатывается.
    </p>
    <Message v-if="failed" severity="error" :closable="false" data-testid="imports-error">
      Направления не загрузились —
      <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <AppTable v-else :value="filtered" :loading="loading" row-key="type" table-testid="imports-directions"
              empty-text="Направлений с таким поиском нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск: направление, что загружает" size="small" class="w100"
                     data-testid="imports-directions-q" />
        </span>
      </template>
      <Column field="title" header="Направление" sortable style="min-width: 220px">
        <template #body="{ data: d }">
          <router-link :to="`/imports/${d.type}`" class="ulink" :data-testid="`import-direction-${d.type}`">{{ d.title }}</router-link>
        </template>
      </Column>
      <Column field="loads" header="Что загружает" sortable style="min-width: 320px" />
      <Column field="changes" header="Что меняет" sortable style="min-width: 380px" />
      <Column field="drafts" header="Черновики" sortable style="width: 110px">
        <template #body="{ data: d }">
          <!-- счётчик ведёт на страницу направления — черновики продолжаются оттуда -->
          <router-link v-if="d.drafts" :to="`/imports/${d.type}`" class="ulink">
            <Tag :value="String(d.drafts)" severity="info" :data-testid="`import-direction-drafts-${d.type}`" />
          </router-link>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column field="last" header="Последний пакет" style="min-width: 240px">
        <template #body="{ data: d }">
          <template v-if="d.last">
            <span class="nowrap">{{ d.last.filename || 'без имени' }}</span>
            <Tag :value="d.last.status_label" :severity="IMPORT_STATUS_SEVERITY[(d as ImportDirection).last!.status]"
                 class="last-status" />
            <span class="muted small nowrap">{{ importWhen(d.last.created_at) }}</span>
          </template>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column header="Действия" frozen align-frozen="right" style="width: 90px">
        <template #body="{ data: d }">
          <Button :icon="d.drafts ? 'pi pi-pencil' : 'pi pi-arrow-right'" size="small"
                  severity="secondary" text rounded :data-testid="`import-direction-open-${d.type}`"
                  :aria-label="d.drafts ? 'Продолжить' : 'Открыть'"
                  v-tooltip.top="d.drafts ? `Продолжить черновик (${d.drafts})` : `Открыть: ${d.title}`"
                  @click="router.push(`/imports/${d.type}`)" />
        </template>
      </Column>
    </AppTable>
    <!-- «всё в одном месте»: смежные разделы, куда уходят результаты и где живут
         справочники, — ссылками от перечня направлений (заказчик 20.12) -->
    <p class="muted small note" data-testid="imports-related">
      Шаблоны схем матриц загружаются в разделе
      <router-link to="/admin/schemas" class="ulink">«Матрицы компетенций»</router-link>;
      справочники должностей и ставок правятся в разделах
      <router-link to="/admin/positions" class="ulink">«Должности»</router-link> и
      <router-link to="/admin/amt" class="ulink">«Должности АМТ»</router-link>.
      <template v-if="auth.can('ROLE_R_AUDIT')">Все пакеты с переходами и аудитом —
        <router-link to="/admin/incoming" class="ulink">«Пакеты импорта»</router-link>.</template>
      <template v-if="auth.can('ROLE_U_SETTINGS')">Места в режиме «На утверждении» —
        <router-link to="/admin/hr-decisions" class="ulink">«Решения по событиям»</router-link>.</template>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { importsApi } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { IMPORT_STATUS_SEVERITY, importWhen, type ImportDirection } from '../domain/importBatch'

const route = useRoute()
const router = useRouter()

const auth = useAuth()

const directions = ref<ImportDirection[]>([])
const loading = ref(true)
const failed = ref(false)
const fQ = ref('')
const filtered = computed(() => {
  const q = fQ.value.trim().toLowerCase()
  return q ? directions.value.filter((d) => `${d.title} ${d.loads} ${d.changes}`.toLowerCase().includes(q))
    : directions.value
})

async function load() {
  loading.value = true
  failed.value = false
  try { directions.value = await importsApi.directions() }
  catch { failed.value = true } /* raise показал причину */
  finally { loading.value = false }
}
onMounted(load)
// возврат на хаб из страницы направления — черновики и последний пакет свежие
watch(() => route.fullPath, (p, prev) => { if (prev && prev !== p && prev.startsWith('/imports/')) void load() })

// прежний адрес мастера (/imports?draft=N) — редирект на страницу этого пакета
watch(() => route.query.draft, async (raw) => {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) return
  try {
    const batch = await importsApi.get(id)
    await router.replace({ path: `/imports/${batch.type}/${id}` })
  } catch { /* пакет удалён: причина — глобальным каналом; остаёмся на перечне */
    await router.replace({ path: '/imports' })
  }
}, { immediate: true })
</script>

<style scoped>
.lead { margin: 0 0 12px; max-width: 900px; }
.note { margin: 10px 0 0; }
.ulink { color: var(--t-primary); text-decoration: none; }
.nowrap { white-space: nowrap; }
.last-status { margin: 0 6px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>

<template>
  <!-- Раздел «Должности» (change position-dictionaries): внутренние названия должностей —
       управляемый справочник; его читают импорт кадровой матрицы (неизвестная должность —
       ошибка маппинга) и шаблон кадровой книги. Должность — сущность: список → карточка
       (/admin/positions/:id) со ставками. Панель — единый вид журналов (02-TABLES);
       список — целиком в памяти, фильтры и сортировка на клиенте -->
  <PositionCard v-if="positionId" :position-id="positionId" />
  <section v-else class="journal" data-testid="positions">
    <!-- название раздела — h1 страницы (AdminView): дубля в панели нет (02-TABLES §«Журналы») -->
    <div class="journal-head">
      <div>
        <p class="muted small journal-note">
          Внутренние названия должностей — справочник: его читают импорт кадровой матрицы
          (неизвестная должность — ошибка маппинга) и шаблон кадровой книги.
          Ставки должности (соответствие АМТ, вилка, премия) — в карточке.
        </p>
      </div>
    </div>
    <Message v-if="failed" severity="error" :closable="false" data-testid="positions-error">
      Должности не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <AppTable v-else attention-exempt="справочник: должности — кадровый реестр, у строки нет «закрыто»"
              :value="rows" size="small" row-key="id" :loading="loading" :rows="50"
              table-testid="positions-table" empty-text="Должностей с такими фильтрами нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: название" size="small" class="w100"
                     data-testid="filter-position-q" />
        </span>
        <Select v-model="amtId" :options="amtOptions" option-label="label" option-value="value"
                placeholder="Должность АМТ" size="small" show-clear class="f-field"
                data-testid="filter-position-amt" />
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="positions-refresh"
                @click="load" />
        <Button v-if="auth.can('ROLE_C_IMPORT')" icon="pi pi-plus" text rounded size="small" severity="secondary"
                aria-label="Добавить должность" v-tooltip.top="'Добавить должность'"
                data-testid="positions-add" @click="add" />
      </template>
      <Column field="name" header="Должность" sortable style="width: 45%">
        <template #body="{ data: p }">
          <!-- название — ссылка на карточку; строка таблицы не кнопка (стандарт таблиц).
               Колонка ≤ 45 % таблицы (приёмка 20.12): длинное название усекается
               многоточием, полное — в подсказке -->
          <button type="button" class="ulink name-link" :title="p.name"
                  :data-testid="`position-open-${p.id}`"
                  @click="open(p.id)">{{ p.name }}</button>
        </template>
      </Column>
      <!-- коды АМТ ставок должности — ссылками в карточки АМТ (Н5, приёмка 20.12: «из
           таблицы кликнуть»); составная колонка — без сортировки; все коды, без «+N» -->
      <Column header="Должности АМТ" style="min-width: 180px">
        <template #body="{ data: p }">
          <template v-if="p.amt_codes?.length">
            <template v-for="(c, ci) in amtRefs(p)" :key="c.id">
              <span v-if="ci > 0" class="muted"> · </span>
              <RouterLink :to="`/admin/amt/${c.id}`" class="ulink"
                          :data-testid="`position-amt-${p.id}-${c.id}`">{{ c.code }}</RouterLink>
            </template>
          </template>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <!-- счётчики — узкие по числу: без width остаток ширины достаётся им, а не «Должности» -->
      <Column field="employees" header="Сотрудников" sortable style="min-width: 140px">
        <template #body="{ data: p }">
          <!-- число — ссылка на отфильтрованный список (ui-rules-guard, П.7) -->
          <router-link class="ulink" :to="`/staff?position=${p.id}`"
                       :data-testid="`position-employees-${p.id}`">{{ p.employees }}</router-link>
        </template>
      </Column>
      <Column field="rates" header="Ставок" sortable style="min-width: 110px" />
      <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 96px">
        <template #body="{ data: p }">
          <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                  aria-label="Переименовать" v-tooltip.top="'Переименовать'"
                  :data-testid="`position-rename-${p.id}`" @click="rename(p)" />
          <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                  aria-label="Удалить" v-tooltip.top="'Удалить'"
                  :data-testid="`position-remove-${p.id}`" @click="remove(p)" />
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import PositionCard from './PositionCard.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { amtApi, positionsApi, type PositionOut } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ positionId?: number }>()

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const { ask } = useAppConfirm()
const toast = useToast()

const positions = ref<PositionOut[]>([])
const amtCodes = ref<{ id: number; code: string; activity: string }[]>([])
const loading = ref(false)
const failed = ref(false)
const q = ref('')

/** фильтр «Должность АМТ»: Select в блоке фильтров (Т2) и ссылка ?amt=<id> из колонки
 *  «Должностей» таблицы АМТ — одно состояние; живёт в адресе — переживает обновление,
 *  снимается крестиком селекта (приёмка 23.12: пометок над таблицей не делать) */
const amtId = ref<number | null>(Number(route.query.amt) || null)

watch(amtId, (id) => {
  const { amt: _dropped, ...query } = route.query
  if (id !== null) query.amt = String(id)
  void router.replace({ query })
})
// ссылка с кодом АМТ открывает вкладку с ?amt= — вкладка в KeepAlive не перемонтируется
watch(() => route.query.amt, (v) => {
  const id = Number(v) || null
  if (id !== amtId.value) amtId.value = id
})

const amtOptions = computed(() =>
  amtCodes.value.map((c) => ({ label: `${c.code} — ${c.activity}`, value: c.id })))

const rows = computed(() => positions.value.filter((p) =>
  (!q.value.trim() || p.name.toLowerCase().includes(q.value.trim().toLowerCase()))
  && (!amtId.value || (p.amt_codes ?? []).some((c) => c.id === amtId.value))))

/** коды АМТ строки — типизированный доступ из слота тела колонки (data — any) */
function amtRefs(p: PositionOut): { code: string; id: number }[] { return p.amt_codes ?? [] }

function open(id: number) { void router.push(`/admin/positions/${id}`) }

async function load() {
  loading.value = true
  failed.value = false
  try {
    const [all, codes] = await Promise.all([
      positionsApi.list(),
      // варианты фильтра и подписи пометки — справочник АМТ; право то же, что у списка
      amtApi.codes().catch(() => [] as { id: number; code: string; activity: string }[]),
    ])
    positions.value = all
    amtCodes.value = codes
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  } finally {
    loading.value = false
  }
}

async function afterChange(summary: string, detail: string) {
  toast.add({ severity: 'success', life: 4000, summary, detail })
  await load()
}

/** новая должность — модалка с полем названия; ОК с пустым полем — без запроса */
async function add() {
  const name = await ask({
    header: 'Новая должность',
    inputLabel: 'Название должности',
    inputPlaceholder: 'например, Аналитик',
    okLabel: 'Добавить',
  })
  if (name === null) return
  const value = name.trim()
  if (!value) return
  try {
    const created = await positionsApi.create(value)
    await afterChange('Должность добавлена', created.name)
  } catch { /* ошибка показана глобальным каналом */ }
}

/** переименование: текущее имя — значение по умолчанию (сотрудники остаются на записи) */
async function rename(p: PositionOut) {
  const name = await ask({
    header: 'Переименовать должность?',
    inputLabel: 'Название должности',
    inputValue: p.name,
    okLabel: 'Переименовать',
  })
  if (name === null) return
  const value = name.trim()
  if (!value || value === p.name) return
  try {
    await positionsApi.rename(p.id, value)
    await afterChange('Должность переименована', value)
  } catch { /* ошибка показана глобальным каналом */ }
}

/** удаление — с числом тех, кто опирается на должность (счётчики строки) */
async function remove(p: PositionOut) {
  const ok = await ask({
    header: 'Удалить должность?',
    message: `Должность «${p.name}»: на неё ссылаются ${p.employees} сотрудников `
      + `и ${p.rates} ставок. Пока есть ссылки, сервер удаление отклонит.`,
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await positionsApi.remove(p.id)
    await afterChange('Должность удалена', p.name)
  } catch { /* ошибка показана глобальным каналом */ }
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// должности перечитывает список, фильтры — на месте
watch(() => route.path, (path) => {
  if (path === '/admin/positions') void load()
})

// смонтированы и в режиме карточки (positionId) — список тогда читает карточка сама
onMounted(() => { if (!props.positionId) void load() })
</script>

<style scoped>
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left;
  color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
/* компактная колонка «Должность» (≤ 45 % таблицы): типичная таблица на 1280 — около
   1000 px, из расчёта её и задан потолок названия; длинное имя — многоточием,
   полное — в подсказке (title) */
.name-link { display: block; max-width: 420px; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
</style>

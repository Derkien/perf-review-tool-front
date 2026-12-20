<template>
  <!-- отдельный раздел «Типы компетенций» (заказчик 16.12: типы — не «внизу таблицы
       матриц», а своим пунктом меню): реестр типов — вкладки профиля и валидация
       импорта строятся по нему -->
  <div data-testid="competency-types">
    <div class="types-toolbar">
      <div>
        <p class="muted small" style="margin:0">
          Реестр типов: вкладки профиля сотрудников и валидация импорта строятся по нему.
          Деактивация скрывает тип из интерфейсов, схемы и разметки сохраняются; удаление не предусмотрено.
        </p>
      </div>
      <Button label="Добавить тип" icon="pi pi-plus" size="small" data-testid="type-create-btn"
              @click="openTypeCreate" />
    </div>

    <!-- фильтры в блоке таблицы (Т2): Код/Название — поиск, Статус — выбором;
         Порядок — число, только сортировка -->
    <AppTable :value="filteredTypes" size="small" data-testid="types-table" style="max-width: 720px">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск: код, название" size="small" class="w100"
                     data-testid="types-q" />
        </span>
        <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                placeholder="Статус" size="small" show-clear class="f-field"
                data-testid="types-status-filter" />
      </template>
      <Column field="code" header="Код" sortable />
      <Column field="title" header="Название" sortable />
      <Column field="order_no" header="Порядок" sortable />
      <Column header="Статус" sortable sort-field="is_active">
        <template #body="{ data: t }">
          <Tag :value="t.is_active ? 'активен' : 'деактивирован'"
               :severity="t.is_active ? 'success' : 'secondary'" data-testid="type-status" />
        </template>
      </Column>
      <Column header="Действия" style="width: 110px">
        <template #body="{ data: t }">
          <span class="acts">
            <Button icon="pi pi-pencil" text rounded size="small" aria-label="Править тип"
                    v-tooltip.top="'Править тип'"
                    :data-testid="`type-edit-${t.code}`" @click="openTypeEdit(t)" />
            <!-- активировать/деактивировать — действием строки: деактивация с
                 подтверждением (вкладка типа скроется), возврат — без -->
            <Button v-if="t.is_active" icon="pi pi-ban" text rounded size="small" severity="danger"
                    aria-label="Деактивировать" v-tooltip.top="'Деактивировать тип'"
                    :data-testid="`type-toggle-${t.code}`" @click="toggleActive(t)" />
            <Button v-else icon="pi pi-check" text rounded size="small" severity="success"
                    aria-label="Активировать" v-tooltip.top="'Вернуть тип в интерфейсы'"
                    :data-testid="`type-toggle-${t.code}`" @click="toggleActive(t)" />
          </span>
        </template>
      </Column>
    </AppTable>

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
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { competencyTypesApi, trackAction, type CompetencyTypeAllRow } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()

const registryTypes = ref<CompetencyTypeAllRow[]>([])
const busy = ref(false)

// --- фильтры таблицы (Т2, клиентские): поиск по коду и названию, статус — выбором ---
const fQ = ref('')
const fStatus = ref<boolean | null>(null)
const STATUS_OPTIONS = [
  { value: true, label: 'активен' },
  { value: false, label: 'деактивирован' },
]
const filteredTypes = computed(() => {
  const s = fQ.value.trim().toLowerCase()
  // == null (не truthiness): значение статуса бывает false («деактивирован»)
  return registryTypes.value.filter((t) =>
    (fStatus.value == null || t.is_active === fStatus.value)
    && (!s || t.code.toLowerCase().includes(s) || t.title.toLowerCase().includes(s)))
})

onMounted(load)

async function load() {
  try {
    registryTypes.value = await competencyTypesApi.all()
  } catch { registryTypes.value = [] }
}

// --- создание/правка/деактивация типа ---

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
        const ok = await askDeactivate(typeForm.value.code)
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

/** подтверждение деактивации — единый текст для правки и действия строки */
function askDeactivate(code: string) {
  return confirmDialog.ask({
    header: `Деактивировать тип «${code}»?`,
    message: 'Вкладка типа скроется из профилей; схемы, разметки и история сохранятся.',
    okLabel: 'Деактивировать', danger: true,
  })
}

/** активировать/деактивировать действием строки: деактивация — с подтверждением */
async function toggleActive(t: CompetencyTypeAllRow) {
  if (t.is_active) {
    const ok = await askDeactivate(t.code)
    if (ok === null) return
  }
  busy.value = true
  try {
    await competencyTypesApi.patch(t.code, { is_active: !t.is_active })
    trackAction('admin.competency-types', { action: 'update', code: t.code })
    toast.add({ severity: 'success',
                summary: t.is_active ? `Тип «${t.code}» деактивирован` : `Тип «${t.code}» активен`, life: 4000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось сохранить тип', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}
</script>

<style scoped>
.types-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.acts { display: flex; gap: 8px; }
.type-form { display: flex; flex-direction: column; gap: 10px; }
.type-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.type-form .switch-row { flex-direction: row; align-items: center; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>

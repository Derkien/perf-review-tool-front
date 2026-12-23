<template>
  <!-- Раздел «Роли» (change access-role-cards, приказ 22.12 order:54): роли — сущность,
       список → карточка (/admin/roles/<код>). Состав роли считает сервер из того же
       источника, что матрицу прав и /auth/me (effective_codes) — ручных списков нет.
       Панель — единый вид журналов (02-TABLES); список — целиком в памяти, фильтры и
       сортировка на клиенте -->
  <RoleCard v-if="roleCode" :role-code="roleCode" />
  <section v-else class="journal" data-testid="roles">
    <div class="journal-head">
      <div>
        <p class="muted small journal-note">
          Роли системы: что собралось под каждой — карточка роли называет открытые
          разделы, действия словами и ограничения пересечений. Права настраиваются в
          «Правах доступа», выдача — в «Пользователях и ролях».
        </p>
      </div>
    </div>
    <Message v-if="failed" severity="error" :closable="false" data-testid="roles-error">
      Роли не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <AppTable v-else attention-exempt="справочник: роли и их права — настройки, у строки нет «закрыто»"
              :value="rows" size="small" row-key="code" :loading="loading" :rows="50"
              table-testid="roles-table" empty-text="Ролей нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: роль, описание" size="small" class="w100"
                     data-testid="filter-role-q" />
        </span>
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="roles-refresh"
                @click="load" />
      </template>
      <Column field="code" header="Роль" sortable style="min-width: 200px">
        <template #body="{ data: row }">
          <!-- название — ссылка на карточку; строка таблицы не кнопка (стандарт таблиц) -->
          <RouterLink :to="`/admin/roles/${row.code}`" class="ulink"
                      :data-testid="`role-open-${row.code}`">{{ roleLabel(row.code) }}</RouterLink>
        </template>
      </Column>
      <Column field="description" header="Описание" style="min-width: 320px">
        <template #body="{ data: row }">
          <span class="small">{{ row.description }}</span>
        </template>
      </Column>
      <!-- число-сводка — ссылка на отфильтрованный список (Т5): пользователи роли —
           «Пользователи и роли» с фильтром роли в адресе; Ф2 — только с правом
           чтения списка, иначе число без ссылки -->
      <Column field="users_count" header="Пользователей" sortable style="min-width: 130px">
        <template #body="{ data: row }">
          <RouterLink v-if="auth.can('ROLE_R_USERS')" :to="`/admin/users?role=${row.code}`" class="ulink"
                      :data-testid="`role-users-${row.code}`">{{ row.users_count }}</RouterLink>
          <span v-else :data-testid="`role-users-${row.code}`">{{ row.users_count }}</span>
        </template>
      </Column>
      <!-- число прав ведёт в карточку — там состав роли по группам (Т5) -->
      <Column field="permissions_count" header="Прав" sortable style="min-width: 90px">
        <template #body="{ data: row }">
          <RouterLink :to="`/admin/roles/${row.code}`" class="ulink"
                      :data-testid="`role-perms-${row.code}`">{{ row.permissions_count }}</RouterLink>
        </template>
      </Column>
      <!-- составная колонка пересечений: значок с подсказкой, число — только сортировка -->
      <Column field="intersections_count" header="Пересечения" sortable style="min-width: 120px">
        <template #body="{ data: row }">
          <i v-if="row.intersections_count" class="pi pi-exclamation-triangle warn-icon"
             :data-testid="`role-intersections-${row.code}`"
             v-tooltip.top="{ value: intersectionTip(row), class: 'tip-wide' }" />
          <span v-else class="muted small">—</span>
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import AppTable from './AppTable.vue'
import RoleCard from './RoleCard.vue'
import { adminApi, type AdminRoleRow } from '../api/endpoints'
import { roleLabel } from '../domain/roles'
import { useAuth } from '../stores/auth'

defineOptions({ name: 'RolesTab' })

const props = defineProps<{ roleCode?: string }>()

const auth = useAuth()
const roles = ref<AdminRoleRow[]>([])
const loading = ref(false)
const failed = ref(false)
const q = ref('')

const rows = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return roles.value
    .map((r) => ({ ...r, intersections_count: r.intersections.length }))
    .filter((r) => !needle
      || [roleLabel(r.code), r.description].some((v) => v && v.toLowerCase().includes(needle)))
})

function intersectionTip(row: AdminRoleRow): string {
  return row.intersections.map((i) => i.restriction).join('\n\n')
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    roles.value = (await adminApi.roles()).roles
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.journal-head { margin-bottom: 8px; }
.journal-note { margin: 0; }
.warn-icon { color: var(--t-warn); }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>

<template>
  <!-- Карточка роли (/admin/roles/:код, change access-role-cards, приказ 22.12
       order:54: «чтобы можно было кликнуть и посмотреть, а что вообще собралось под
       этой конкретной ролью, какие действия доступны»). Что доступно — открытые
       разделы меню (тот же маппинг, что строит меню) и действия словами по группам
       каталога; числа — ссылками на отфильтрованные списки (Т5); перекрёстные
       ссылки на связанные роли и матрицу (Н5); пересечения ролей — с подсветкой
       (order:78). Референс (К8): карточка должности (PositionCard) -->
  <div class="role-card" data-testid="role-card">
    <p v-if="loading" class="muted small">Роль загружается…</p>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="role-card-error">
      Роль «{{ roleCode }}» не загрузилась.
    </Message>
    <Message v-else-if="!card" severity="info" :closable="false" data-testid="role-not-found">
      Роль не найдена — проверьте адрес.
    </Message>
    <template v-else>
      <h2 style="margin:0" data-testid="role-card-title">{{ roleLabel(card.role) }}</h2>
      <p class="muted" data-testid="role-card-description">{{ card.description }}</p>
      <p class="small meta" data-testid="role-card-meta">
        <!-- число-сводка — ссылка на отфильтрованный список (Т5) -->
        Пользователей: <!-- Ф2: список пользователей открывается только с правом его чтения,
             без права — число без ссылки -->
        <RouterLink v-if="auth.can('ROLE_R_USERS')" :to="`/admin/users?role=${card.role}`" class="ulink"
                    data-testid="role-card-users">{{ card.users_count }}</RouterLink>
        <span v-else data-testid="role-card-users">{{ card.users_count }}</span>
        · Прав: {{ card.is_superuser ? 'все' : card.permissions.length }}
        <template v-if="!card.is_superuser">
          · <RouterLink :to="`/admin/rights?group=${activeGroup}`" class="ulink"
                        data-testid="role-card-matrix">Права доступа →</RouterLink>
        </template>
      </p>

      <!-- пересечения ролей — подсветкой (order:78: «о которых можно подсвечивать») -->
      <div class="intersections" data-testid="role-card-intersections">
        <h3>Пересечения ролей</h3>
        <div v-for="i in card.intersections" :key="i.key" class="warn-box" role="note">
          <i class="pi pi-exclamation-triangle" aria-hidden="true" />
          <div>
            <b>{{ intersectionTitle(i) }}</b>
            <div>{{ i.restriction }}</div>
            <div class="muted small">Действует: {{ i.applies_to }}</div>
          </div>
        </div>
        <p v-if="!card.intersections.length" class="muted small">
          Пересечений нет — эта роль в правилах пересечений не участвует.
        </p>
      </div>

      <!-- что роль открывает в меню: тот же маппинг, что строит левое меню -->
      <div class="block" data-testid="role-card-sections">
        <h3>Открытые разделы меню</h3>
        <ul v-if="sections.length" class="plain-list">
          <li v-for="s in sections" :key="s.to">
            <RouterLink :to="s.to" class="ulink">{{ s.label }}</RouterLink>
          </li>
        </ul>
        <p v-else class="muted small">Отдельных разделов меню роль не открывает.</p>
      </div>

      <!-- действия словами, сгруппированы по разделам каталога (сущностям) -->
      <div class="block" data-testid="role-card-permissions">
        <h3>Действия</h3>
        <p v-if="card.is_superuser" class="muted small">
          Администратор — суперпользователь: весь каталог прав действует неявно,
          матрицей не настраивается.
        </p>
        <template v-else>
          <div v-for="g in grouped" :key="g.group" class="perm-group">
            <!-- число-сводка группы — ссылка на матрицу с фильтром по группе (Т5) -->
            <h4>
              {{ g.group }}
              <RouterLink :to="`/admin/rights?group=${g.group}`" class="ulink count"
                          :data-testid="`role-card-group-${slug(g.group)}`">{{ g.items.length }}</RouterLink>
            </h4>
            <ul class="plain-list">
              <li v-for="p in g.items" :key="p.code">
                <span :data-testid="`role-perm-${p.code}`">{{ p.title }}</span>
                <span class="muted small" v-tooltip.top="p.description">{{ p.description }}</span>
              </li>
            </ul>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Message from 'primevue/message'
import { adminApi, type RightInfo, type RoleComposition, type RoleIntersectionInfo } from '../api/endpoints'
import { sectionsForCodes, rightSections } from '../domain/rights'
import { roleLabel } from '../domain/roles'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'

const props = defineProps<{ roleCode: string }>()

const card = ref<RoleComposition | null>(null)
const loading = ref(false)
const failed = ref(false)
const pageLabel = usePageLabel()
// Ф2: ссылка в «Пользователи и роли» — только с правом чтения списка
const auth = useAuth()

const sections = computed(() =>
  sectionsForCodes((card.value?.permissions || []).map((p) => p.code)))

/** первая группа каталога с правами роли — для ссылки «Права доступа» (?group=) */
const activeGroup = computed(() => grouped.value[0]?.group || '')

const grouped = computed<{ group: string; items: RightInfo[] }[]>(() => {
  const out: { group: string; items: RightInfo[] }[] = []
  for (const p of card.value?.permissions || []) {
    const last = out[out.length - 1]
    if (last && last.group === p.group) last.items.push(p)
    else out.push({ group: p.group, items: [p] })
  }
  return out
})

/** testid: кириллица допустима, пробелы — нет */
const slug = (g: string) => g.replaceAll(' ', '-')

/** «выдача вместе с … → ограничение …»: триггерная роль — с любой другой,
 *  прочая — в паре с триггерной */
function intersectionTitle(i: RoleIntersectionInfo): string {
  const withRoles = i.trigger_roles.filter((r) => r !== props.roleCode)
    .map((r) => `«${roleLabel(r)}»`)
  const pair = i.with_any_other && i.part === 'trigger'
    ? 'с любой другой ролью'
    : withRoles.length ? `с ${withRoles.join(' или ')}`
      : 'с ролью руководителя'
  return `Выдача вместе ${pair}`
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    card.value = await adminApi.roleComposition(props.roleCode)
    if (card.value) pageLabel.set(roleLabel(card.value.role))
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.role-card { display: flex; flex-direction: column; gap: 4px; }
.meta { margin: 4px 0 0; }
h3 { font-size: 1rem; margin: 14px 0 6px; }
h4 { font-size: 0.9rem; margin: 10px 0 4px; display: flex; gap: 8px; align-items: baseline; }
h4 .count { font-size: 0.85rem; }
.block { margin-top: 6px; }
.plain-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.plain-list .muted { display: block; max-width: 680px; }
/* подсветка ограничения пересечения (order:78) */
.intersections { margin-top: 4px; }
.warn-box { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px;
  border: 1px solid var(--t-warn); background: var(--t-surface-alt);
  border-radius: 8px; margin-bottom: 8px; max-width: 760px; }
.warn-box i { color: var(--t-warn); margin-top: 2px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>

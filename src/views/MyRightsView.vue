<template>
  <!-- «Мои права» (change access-role-cards, order:54): сводка того, что доступно
       пользователю — роли, открытые разделы меню и действия словами. Считается из
       /auth/me (тот же Principal) без нового источника истины: человекочитаемый
       текст и пересечения ролей отдаёт GET /auth/my-rights, разделы меню выводит
       тот же маппинг, что строит левое меню (domain/rights). Страница профиля:
       вход — пункт «Мои права» меню профиля (клик на аватар в шапке, Н11), пункта
       в левом меню нет. Пользователю —
       упрощённо (названия), администратору — развёрнуто (с описаниями каждого
       права, order:54: «для пользователя сделать упрощенно, для администратора
       расширенный»). Референс (К8): GitLab — страницы профиля секциями -->
  <div class="page">
    <section class="journal" data-testid="my-rights">
      <div class="journal-head">
        <div>
          <h1 class="journal-title">Мои права</h1>
          <p class="muted small journal-note">
            Что доступно вам в системе: роль, открытые разделы и действия. Пересечения
            ролей подсвечиваются, если накладывают ограничения.
          </p>
        </div>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Перечитать права'"
                data-testid="my-rights-refresh" @click="load" />
      </div>

      <p v-if="loading" class="muted small" style="margin:8px 0 0">Права загружаются…</p>
      <Message v-else-if="failed" severity="error" :closable="false" data-testid="my-rights-error">
        Права не загрузились — нажмите «Обновить».
      </Message>
      <template v-else-if="data">
        <!-- роль (роли) с описанием -->
        <div class="roles" data-testid="my-rights-roles">
          <div v-for="r in data.roles" :key="r.code" class="role-row">
            <b>{{ roleLabel(r.code) }}</b>
            <span class="muted small">{{ r.description }}</span>
          </div>
        </div>

        <!-- пересечения ролей — с подсветкой (order:78); одной роли — «пересечений нет» -->
        <div v-if="data.intersections.length" class="intersections"
             data-testid="my-rights-intersections">
          <h2>Пересечения ролей</h2>
          <div v-for="i in data.intersections" :key="i.key" class="warn-box" role="note">
            <i class="pi pi-exclamation-triangle" aria-hidden="true" />
            <div>
              <b>{{ i.restriction }}</b>
              <div class="muted small">Действует: {{ i.applies_to }}</div>
            </div>
          </div>
        </div>
        <p v-else class="muted small no-intersections" data-testid="my-rights-no-intersections">
          Пересечений нет — сочетание ваших ролей ограничений не накладывает.
        </p>

        <!-- открытые разделы меню: тот же маппинг, что строит левое меню (одна логика) -->
        <div class="sections-block">
          <h2>Открытые разделы</h2>
          <ul v-if="sections.length" class="section-links" data-testid="my-rights-sections">
            <li v-for="s in sections" :key="s.to">
              <RouterLink :to="s.to" class="ulink">{{ s.label }}</RouterLink>
            </li>
          </ul>
          <p v-else class="muted small">
            Ваши права не открывают отдельных разделов меню — нужные действия появляются
            внутри общих страниц (например, свои данные в карточке сотрудника).
          </p>
        </div>

        <!-- действия словами, сгруппированы по разделам каталога прав -->
        <div class="actions-block">
          <h2>Что я могу делать</h2>
          <p v-if="!data.permissions.length" class="muted small" data-testid="my-rights-empty">
            Специальных прав у вас нет — доступны общие действия любого вошедшего
            (свои данные, уведомления).
          </p>
          <div v-for="g in grouped" :key="g.group" class="perm-group">
            <h3>{{ g.group }}</h3>
            <ul>
              <li v-for="p in g.items" :key="p.code">
                <RouterLink v-if="firstSection(p.code)" :to="firstSection(p.code)!.to" class="ulink"
                            :data-testid="`my-right-${p.code}`">{{ p.title }}</RouterLink>
                <span v-else :data-testid="`my-right-${p.code}`">{{ p.title }}</span>
                <!-- развёрнутый вид администратора: описание каждого права -->
                <span v-if="data.is_superuser && p.description" class="muted small perm-desc">
                  {{ p.description }}
                </span>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { authApi, type MyRightsData, type RightInfo } from '../api/endpoints'
import { sectionsForCodes, rightSections } from '../domain/rights'
import { roleLabel } from '../domain/roles'

const data = ref<MyRightsData | null>(null)
const loading = ref(false)
const failed = ref(false)

/** открытые разделы — без повторов, в порядке меню */
const sections = computed(() =>
  sectionsForCodes((data.value?.permissions || []).map((p) => p.code)))

/** действия по группам каталога (порядок групп и прав — как в матрице прав) */
const grouped = computed<{ group: string; items: RightInfo[] }[]>(() => {
  const out: { group: string; items: RightInfo[] }[] = []
  for (const p of data.value?.permissions || []) {
    const last = out[out.length - 1]
    if (last && last.group === p.group) last.items.push(p)
    else out.push({ group: p.group, items: [p] })
  }
  return out
})

/** действие, открывающее раздел, — ссылкой в этот раздел (Н5) */
function firstSection(code: string) {
  return rightSections(code)[0] ?? null
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    data.value = await authApi.myRights()
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.journal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.journal-title { margin: 0; }
.journal-note { margin: 4px 0 0; }
.roles { display: flex; flex-direction: column; gap: 6px; margin: 14px 0 0; }
.role-row { display: flex; flex-direction: column; gap: 2px; }
.intersections, .sections-block, .actions-block { margin-top: 18px; }
h2 { font-size: 1.05rem; margin: 0 0 8px; }
h3 { font-size: 0.92rem; margin: 10px 0 4px; }
/* подсветка ограничения (order:78: «о которых можно подсвечивать на такой странице») */
.warn-box { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px;
  border: 1px solid var(--t-warn); background: var(--t-surface-alt);
  border-radius: 8px; margin-bottom: 8px; }
.warn-box i { color: var(--t-warn); margin-top: 2px; }
.section-links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.perm-group ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.perm-desc { display: block; max-width: 640px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
.no-intersections { margin: 12px 0 0; }
</style>

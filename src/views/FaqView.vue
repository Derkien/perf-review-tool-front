<template>
  <!-- Раздел FAQ (change faq, приказ 22.12 order:87: «вот эти все "мини гайды" с поиском
       хуйни в раздел "faq"… ну и там ссылки на разделы должны быть»): список статей с
       клиентским поиском слева, статья справа; статья — по адресу /faq/<id>, возврат —
       крошкой «FAQ» (Н2). Статьи — структурированные данные (src/faq/articles.ts),
       факты бьётся с функционалом гвард L10 (правило П9). Статья с меткой аудитории
       видна только адресованной роли (Ф2: право раньше списка). Схема механики —
       StateMachineDiagram (К6). Референс (К8): Notion Help & Docs — список статей
       слева, содержимое справа, поиск сверху; GitLab Help — раздел помощи в сайдбаре -->
  <div class="page">
    <section class="journal faq" data-testid="faq">
      <div class="journal-head">
        <div>
          <h1 class="journal-title">FAQ</h1>
          <p class="muted small journal-note">
            Мини-гайды по системе: цикл, анкеты, пиры, история сущностей. Каждый шаг —
            со ссылкой на раздел, где это видно; статьи обновляются вместе с механикой.
          </p>
        </div>
        <InputText v-model="q" class="faq-search-input" placeholder="Поиск по статьям"
                   aria-label="Поиск по статьям" data-testid="faq-search" />
      </div>

      <div class="faq-body">
        <nav class="faq-list" data-testid="faq-list" aria-label="Статьи FAQ">
          <RouterLink v-for="a in filtered" :key="a.id" :to="`/faq/${a.id}`"
                      class="faq-item" :class="{ active: a.id === routeId }" data-testid="faq-item">
            <b>{{ a.title }}</b>
            <span class="muted small">{{ a.summary }}</span>
            <span class="muted small">Обновлено {{ fmtDate(a.updated) }}</span>
          </RouterLink>
          <p v-if="!filtered.length" class="muted small faq-note" data-testid="faq-empty">
            По запросу «{{ q }}» ничего не нашлось — попробуйте другое слово или очистите поиск.
          </p>
        </nav>

        <article v-if="current" class="faq-article" data-testid="faq-article">
          <h2 class="faq-article-title" data-testid="faq-article-title">{{ current.title }}</h2>
          <p class="muted small">Обновлено {{ fmtDate(current.updated) }}</p>
          <p class="faq-summary muted">{{ current.summary }}</p>

          <template v-for="(b, i) in current.blocks" :key="i">
            <p v-if="b.kind === 'p'">{{ b.text }}</p>
            <ul v-else-if="b.kind === 'ul'" class="faq-ul">
              <li v-for="(t, j) in b.items" :key="j">{{ t }}</li>
            </ul>
            <ol v-else-if="b.kind === 'steps'" class="faq-steps">
              <li v-for="(s, j) in b.items" :key="j">{{ s.text }}
                <RouterLink v-if="s.link" :to="s.link.to">{{ s.link.label }}</RouterLink>
              </li>
            </ol>
            <div v-else-if="b.kind === 'machine' && current.machine" class="faq-machine">
              <StateMachineDiagram :machine="current.machine" />
            </div>
          </template>

          <div v-if="current.links.length" class="faq-links">
            <h3>Разделы</h3>
            <ul class="faq-links-list">
              <li v-for="l in current.links" :key="l.to">
                <RouterLink :to="l.to">{{ l.label }}</RouterLink>
              </li>
            </ul>
          </div>
        </article>

        <div v-else-if="routeId" class="faq-hint" data-testid="faq-missing">
          <p class="muted">Такой статьи нет — выберите из списка слева.</p>
        </div>
        <div v-else class="faq-hint" data-testid="faq-choose">
          <p class="muted">Выберите статью слева — здесь откроется гайд.</p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import InputText from 'primevue/inputtext'
import StateMachineDiagram from '../components/StateMachineDiagram.vue'
import { FAQ_ARTICLES } from '../faq/articles'
import type { FaqArticle } from '../faq/types'
import { useAuth } from '../stores/auth'
import { usePageLabel } from '../composables/usePageLabel'

const route = useRoute()
const q = ref('')
const auth = useAuth()
const { set, clear } = usePageLabel()

const routeId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))

/** Ф2 (право раньше списка): статья с меткой аудитории — только адресованной роли */
const role = computed(() => auth.me?.role ?? '')
const visible = computed(() =>
  FAQ_ARTICLES.filter((a) => !a.audience || (a.audience as string[]).includes(role.value)))

/** поиск по заголовку, описанию и тексту блоков (клиентский — статей десятки) */
const searchable = (a: FaqArticle): string => [a.title, a.summary, ...a.blocks.flatMap((b) =>
  b.kind === 'p' ? [b.text] : b.kind === 'ul' ? b.items
  : b.kind === 'steps' ? b.items.map((s) => s.text) : [])].join('\n').toLowerCase()

const filtered = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return visible.value.filter((a) => !needle || searchable(a).includes(needle))
})

/** статья по адресу — из видимых (прямая ссылка работает независимо от поиска) */
const current = computed(() => visible.value.find((a) => a.id === routeId.value))

watchEffect(() => {
  // подпись последней крошки: «Perf Review › FAQ › <статья>»; на списке подписи нет
  if (current.value) set(current.value.title)
  else clear()
})

const fmtDate = (iso: string): string => iso.split('-').reverse().join('.')
</script>

<style scoped>
.faq { background: var(--t-surface); border: 1px solid var(--t-border); border-radius: 10px;
  padding: 16px; }
.faq-search-input { min-width: 220px; }
.faq-body { display: grid; grid-template-columns: minmax(260px, 340px) 1fr; gap: 16px;
  margin-top: 12px; align-items: start; }
/* список статей: карточка-строка, активная — подсвечена (Notion: выбранный пункт списка) */
.faq-list { display: flex; flex-direction: column; gap: 8px; }
.faq-item { display: flex; flex-direction: column; gap: 4px; padding: 12px;
  border: 1px solid var(--t-border); border-radius: 8px; text-decoration: none;
  color: var(--t-text); background: var(--t-surface); }
.faq-item:hover { border-color: var(--t-primary-soft); }
.faq-item.active { border-color: var(--t-primary); background: var(--t-primary-tint); }
.faq-article { padding: 4px 4px 0; min-width: 0; }
.faq-article-title { margin: 0 0 4px; }
.faq-summary { margin: 8px 0 0; max-width: 72ch; }
.faq-article p { max-width: 72ch; }
.faq-ul, .faq-steps { max-width: 72ch; display: flex; flex-direction: column; gap: 6px; }
.faq-steps li { margin-bottom: 4px; }
.faq-machine { margin: 12px 0; padding: 12px; border: 1px solid var(--t-border);
  border-radius: 8px; overflow-x: auto; max-width: 100%; }
.faq-links { margin-top: 16px; padding: 12px; border: 1px solid var(--t-border); border-radius: 8px; }
.faq-links-list { list-style: none; margin: 0; padding: 0; display: flex;
  flex-direction: column; gap: 6px; }
.faq-hint { padding: 16px; border: 1px dashed var(--t-border); border-radius: 8px; }
.faq-hint p, .faq-note { margin: 0; }
.faq a { color: var(--t-primary); text-decoration: none; }
.faq a:hover { text-decoration: underline; }
/* узкий экран: список над статьёй (К9) */
@media (max-width: 900px) {
  .faq-body { grid-template-columns: 1fr; }
}
</style>

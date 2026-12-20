<template>
  <!-- Раздел «Решения по событиям» (change external-hr-events): очередь ручного привода
       внешних кадровых событий — места в режиме «На утверждении», которые пакет не
       выполнил сам; примените или пропустите. Режимы мест — в настройках; пакеты — в
       разделе «Пакеты импорта». Один раздел — одна таблица (заказчик 20.12) -->
  <section class="journal" data-testid="hr-decisions">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Ждут решения: {{ pending.length }}</h2>
        <p class="muted small journal-note">
          Последствия мест в режиме «На утверждении»: кадровый пакет их не выполнил —
          примените или пропустите.
        </p>
      </div>
    </div>
    <Message v-if="failed" severity="error" :closable="false" data-testid="hr-decisions-error">
      Решения не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <HrDecisionsTable v-else :decisions="pending" testid="pending-decisions"
                      empty-text="Нет решений, ждущих применения" @changed="load" />
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import HrDecisionsTable from './HrDecisionsTable.vue'
import Message from 'primevue/message'
import { hrEventsApi, type HrDecision } from '../api/endpoints'

const route = useRoute()
const pending = ref<HrDecision[]>([])
const failed = ref(false)

async function load() {
  failed.value = false
  try {
    pending.value = await hrEventsApi.decisions()
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  }
}

// вкладки админки не перемонтируются: возврат на раздел перечитывает очередь
watch(() => route.path, (path) => {
  if (path === '/admin/hr-decisions') void load()
})

onMounted(load)
</script>

<style scoped>
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit;
  color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
</style>

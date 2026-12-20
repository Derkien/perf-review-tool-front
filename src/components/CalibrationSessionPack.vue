<template>
  <!-- Пакет сотрудника на калибровке (перенесён из карточки сессии как был, П2):
       рекомендация системы, AI-предсказания, пиры, оценки руклей, эффективность
       и светофор, достижения, радар компетенций по типам сессии. -->
  <Card :data-testid="`calibration-pack-${pack.employee.id}`">
    <template #title>{{ pack.employee.full_name }} · {{ pack.employee.grade }}</template>
    <template #subtitle>{{ pack.employee.position }} · {{ pack.employee.team }}</template>
    <template #content>
      <div class="insights">
        <div class="ins-card">
          <h2>Рекомендация системы</h2>
          <div class="big-letter" :style="{ color: letterColor(rec.letter) }">
            {{ rec.letter }}{{ rec.borderline || '' }}
          </div>
          <div v-for="c in rec.components" :key="c.name" class="comp">
            <span>{{ compNames[c.name] || c.name }}</span>
            <div class="comp-bar"><div v-if="c.value != null" :style="{ width: c.value * 100 + '%' }" /></div>
            <span class="muted">{{ c.value != null ? Math.round(c.value * 100) + '%' : 'нет' }}</span>
          </div>
        </div>
        <div class="ins-card" v-if="pack.ai_predictions?.length">
          <h2>AI-предсказания</h2>
          <div v-for="(ai, i) in pack.ai_predictions" :key="i">
            <b :style="{ color: letterColor(ai.letter) }">{{ ai.letter }}</b>
            <span class="muted"> · {{ ai.provider }}/{{ ai.model }}</span>
            <p class="muted">{{ ai.rationale }}</p>
          </div>
        </div>
        <div class="ins-card">
          <h2>Пиры</h2>
          <template v-if="pack.peer_stats">
            <div class="kv"><span>Ответов</span><b>{{ pack.peer_stats.num_of_answers }}/{{ pack.peer_stats.num_of_peers }}</b></div>
            <div class="kv"><span>Средняя</span>
              <b :style="{ color: letterColor(pack.peer_stats.avg_rating) }">
                {{ pack.peer_stats.avg_rating }} ({{ pack.peer_stats.avg_rating_num }})</b></div>
          </template>
          <p v-else class="muted">нет данных</p>
        </div>
        <div class="ins-card">
          <h2>Оценки руклей</h2>
          <div v-for="m in pack.manager_reviews" :key="m.role" class="kv">
            <span>{{ m.role === 'line-manager' ? 'Линейный' : 'Функциональный' }}</span>
            <b>{{ m.ratings ? letterOf(m.ratings) : '—' }} {{ m.submitted ? '' : '(черновик)' }}</b>
          </div>
          <p v-if="!pack.manager_reviews?.length" class="muted">нет</p>
        </div>
        <div class="ins-card">
          <h2>Эффективность / светофор</h2>
          <SparkLine v-if="pack.efficiency?.length" :points="pack.efficiency.map((e) => ({ label: e.month, value: e.value }))" :height="40" />
          <SparkLine v-if="pack.traffic?.length" color="var(--t-warn-bright)" :points="pack.traffic.map((t) => ({ label: t.month, value: t.value }))" :height="40" />
          <p v-if="!pack.efficiency?.length && !pack.traffic?.length" class="muted">нет данных</p>
        </div>
      </div>
      <h2>Достижения</h2>
      <div v-for="(a, i) in pack.achievements" :key="i" class="ach">
        <b class="muted">#{{ Number(i) + 1 }}</b>
        <p>{{ a.text }}</p>
      </div>
      <h2>Радар компетенций <span v-if="pack.assessed_type_codes?.length"
        class="muted small">(анкеты: {{ pack.assessed_type_codes.join(', ') }})</span></h2>
      <RadarChart v-if="pack.competency_radar?.axis?.length"
                  :axis="pack.competency_radar.axis" :self="pack.competency_radar.self"
                  :manager="pack.competency_radar.manager" :norm="pack.competency_radar.norm" />
      <p v-else class="muted">нет разметок</p>
    </template>
  </Card>
</template>

<script setup lang="ts">
import Card from 'primevue/card'
import RadarChart from './RadarChart.vue'
import SparkLine from './SparkLine.vue'
import { computed } from 'vue'
import { letterColor } from '../domain/gradeColors'

/** Пакет сотрудника (GET …/pack/{employee_id}) — то, что рендерим. */
export interface CalibPack {
  employee: { id: number; full_name: string; grade: string; team: string
              position: string; hire_date: string | null }
  achievements: { text: string }[]
  peer_stats: { num_of_answers: number; num_of_peers: number
                avg_rating: string; avg_rating_num: string } | null
  manager_reviews: { role: string; ratings?: { letter: string }[]; submitted: boolean }[]
  competency_radar: { axis: string[]; self: (number | null)[]; manager: (number | null)[]
                      norm: (number | null)[] }
  assessed_type_ids: number[]
  assessed_type_codes: string[]
  efficiency: { month: string; value: number }[]
  traffic: { month: string; value: number; label: string }[]
  rule_recommendation: { letter: string; borderline: string
                         components: { name: string; value: number | null }[] }
  ai_predictions?: { provider: string; model: string; letter: string
                     confidence: number; rationale: string }[]
}

const props = defineProps<{ pack: CalibPack }>()

const rec = computed(() => props.pack.rule_recommendation)

const compNames: Record<string, string> = {
  peers: 'Пиры', line: 'Лин. рукль', functional: 'Функц. рукль',
  matrix: 'Матрица', efficiency: 'Эффективность',
}

function letterOf(ratings: { letter: string }[]): string {
  if (!ratings?.length) return '—'
  const vals = ratings.map((r) => 'ABCDE'.indexOf(r.letter) + 1)
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length
  return avg >= 4.5 ? 'A' : avg >= 3.5 ? 'B' : avg >= 2.5 ? 'C' : avg >= 1.5 ? 'D' : 'E'
}
</script>

<style scoped>
.insights { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.ins-card { border: 1px solid var(--t-border); border-radius: 8px; padding: 10px; }
.big-letter { font-size: 2.2rem; font-weight: 800; }
.comp { display: flex; align-items: center; gap: 8px; margin: 4px 0; font-size: 0.8rem; }
.comp > span:first-child { width: 100px; }
.comp-bar { flex: 1; height: 8px; background: var(--t-surface-alt); border-radius: 4px; }
.comp-bar > div { height: 100%; background: var(--t-primary-soft); border-radius: 4px; }
.kv { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; }
.ach { border-left: 3px solid var(--t-border-strong); padding: 4px 10px; margin: 8px 0; }
.ach p { margin: 4px 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
</style>

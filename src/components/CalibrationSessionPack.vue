<template>
  <!-- Пакет сотрудника на калибровке (П2: как работал) — редизайн по приказу
       22.12 («упаковывай всё… хотя бы по табам по сотруднику»): шапка-сводка
       (рекомендация, пиры, рукли, эффективность/светофор, AI) всегда видна,
       детали — по табам: «Компетенции» (компактный радар + таблица с оценками),
       «Достижения», «Сессия ассесмента» (переход, Н4/Н5). Референс раскладки —
       master-detail с табами сущности (Outlook: список писем + вкладки чтения).
       Данные — CalibPackView из domain (разбор словарей в одном месте). -->
  <Card :data-testid="`calibration-pack-${pack.employee.id}`">
    <template #title>{{ pack.employee.full_name }} · {{ pack.employee.grade }}</template>
    <template #subtitle>{{ pack.employee.position }} · {{ pack.employee.team }}</template>
    <template #content>
      <!-- шапка-сводка: главное — без прокрутки и без прятанья (К5) -->
      <div class="insights">
        <div class="ins-card rec-card">
          <h2>Рекомендация системы</h2>
          <div class="rec-row">
            <div class="big-letter" :style="{ color: letterColor(rec.letter) }">
              {{ rec.letter }}{{ rec.borderline || '' }}
            </div>
            <div class="rec-comps">
              <div v-for="c in rec.components" :key="c.name" class="comp">
                <span>{{ compNames[c.name] || c.name }}</span>
                <div class="comp-bar"><div v-if="c.value != null" :style="{ width: c.value * 100 + '%' }" /></div>
                <span class="muted">{{ c.value != null ? Math.round(c.value * 100) + '%' : 'нет' }}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="ins-card">
          <h2>Пиры</h2>
          <template v-if="pack.peerStats">
            <div class="kv"><span>Ответов</span><b>{{ pack.peerStats.answers }}/{{ pack.peerStats.peers }}</b></div>
            <div class="kv"><span>Средняя</span>
              <b :style="{ color: letterColor(pack.peerStats.avg) }">
                {{ pack.peerStats.avg }} ({{ pack.peerStats.avgNum }})</b></div>
          </template>
          <p v-else class="muted">нет данных</p>
        </div>
        <div class="ins-card">
          <h2>Оценки руклей</h2>
          <div v-for="m in pack.managerReviews" :key="m.role" class="kv">
            <span>{{ m.role === 'line-manager' ? 'Линейный' : 'Функциональный' }}</span>
            <b :style="{ color: letterColor(m.letter) }">{{ m.letter }}</b>
            {{ m.submitted ? '' : '(черновик)' }}
          </div>
          <p v-if="!pack.managerReviews.length" class="muted">нет</p>
        </div>
        <div class="ins-card">
          <h2>Эффективность / светофор</h2>
          <SparkLine v-if="pack.efficiency.length"
                     :points="pack.efficiency.map((e) => ({ label: e.month, value: e.value }))" :height="40" />
          <SparkLine v-if="pack.traffic.length" color="var(--t-warn-bright)"
                     :points="pack.traffic.map((t) => ({ label: t.label || t.month, value: t.value }))" :height="40" />
          <p v-if="!pack.efficiency.length && !pack.traffic.length" class="muted">нет данных</p>
        </div>
        <div class="ins-card" v-if="pack.aiPredictions.length">
          <h2>AI-предсказания</h2>
          <div v-for="ai in pack.aiPredictions" :key="`${ai.provider}-${ai.model}`">
            <b :style="{ color: letterColor(ai.letter) }">{{ ai.letter }}</b>
            <span class="muted"> · {{ ai.provider }}/{{ ai.model }}</span>
            <p class="muted">{{ ai.rationale }}</p>
          </div>
        </div>
      </div>

      <!-- детали по сотруднику — табами (К8): ничего не толкается, радар компактный -->
      <Tabs value="competencies" lazy data-testid="calibration-pack-tabs">
        <TabList>
          <Tab value="competencies" data-testid="pack-tab-competencies">Компетенции</Tab>
          <Tab value="achievements" data-testid="pack-tab-achievements">Достижения</Tab>
          <Tab value="assessment" data-testid="pack-tab-assessment">Сессия ассесмента</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="competencies">
            <RadarChart v-if="pack.radar.axis.length"
                        :axis="pack.radar.axis" :self="pack.radar.self"
                        :manager="pack.radar.manager" :norm="pack.radar.norm"
                        height="240px" />
            <p v-else class="muted">нет разметок</p>
            <!-- детализация радара: те же серии по пунктам (один запрос пакета) -->
            <AppTable v-if="compRows.length" attention-exempt="состав: компетенции пакета калибровки — детализация радара одной оценки, читают"
                      :value="compRows" size="small"
                      table-testid="calibration-pack-competencies" striped-rows
                      :rows="10">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="fComp" placeholder="Поиск: компетенция" size="small"
                             class="w100" data-testid="calibration-pack-comp-q" />
                </span>
                <Select v-if="compCategories.length > 1" v-model="fCompCat"
                        :options="compCategories" placeholder="Категория" size="small"
                        show-clear class="f-field" data-testid="calibration-pack-comp-cat" />
              </template>
              <Column field="name" header="Компетенция" sortable style="min-width: 200px" />
              <Column field="category" header="Категория" sortable style="width: 140px" />
              <Column field="self" header="Самооценка" sortable style="width: 120px">
                <template #body="{ data: r }">{{ r.self ?? '—' }}</template>
              </Column>
              <Column field="manager" header="Руководитель" sortable style="width: 130px">
                <template #body="{ data: r }">{{ r.manager ?? '—' }}</template>
              </Column>
              <Column field="norm" header="Норма грейда" sortable style="width: 130px" />
            </AppTable>
          </TabPanel>

          <TabPanel value="achievements">
            <!-- приказ 22.12: «достижения, которые нужно почитать… чтобы это было видно» -->
            <div v-if="pack.achievements.length" class="ach-list"
                 data-testid="calibration-pack-achievements">
              <div v-for="(a, i) in pack.achievements" :key="i" class="ach">
                <b class="muted">#{{ i + 1 }}</b>
                <p>{{ a.text }}</p>
              </div>
            </div>
            <p v-else class="muted">Достижений нет — сотрудник ещё не отправил анкету
              самооценки этого цикла.</p>
          </TabPanel>

          <TabPanel value="assessment">
            <template v-if="pack.assessmentSession">
              <p class="muted small" style="margin-top:0">
                Сессия ассесмента:
                <Tag :value="sessionStatusLabel(pack.assessmentSession.status)"
                     :severity="sessionStatusSeverity(pack.assessmentSession.status)" />
                <template v-if="pack.assessedTypeCodes.length">
                  · анкеты: {{ pack.assessedTypeCodes.join(', ') }}
                </template>
              </p>
              <p class="muted small">Кто какие оценки и комментарии поставил, подтверждения
                сторон и история — в карточке сотрудника на вкладке «Компетенции».</p>
              <!-- переход к сессии ассесмента (Н4/Н5): роутером, возврат — крошкой -->
              <Button icon="pi pi-arrow-up-right" label="Открыть сессию ассесмента"
                      severity="secondary" size="small" outlined
                      data-testid="calibration-open-assessment"
                      @click="openAssessment" />
            </template>
            <p v-else class="muted" data-testid="calibration-no-assessment">
              Сессий ассесмента у сотрудника нет — запустить можно из его карточки.
            </p>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </Card>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import RadarChart from './RadarChart.vue'
import SparkLine from './SparkLine.vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { letterColor } from '../domain/gradeColors'
import { sessionStatusLabel, sessionStatusSeverity } from '../domain/assessment'
import type { CalibPackView, CalibRadarItem } from '../domain/calibration'

const props = defineProps<{ pack: CalibPackView }>()

const router = useRouter()

const rec = computed(() => props.pack.recommendation)

const compNames: Record<string, string> = {
  peers: 'Пиры', line: 'Лин. рукль', functional: 'Функц. рукль',
  matrix: 'Матрица', efficiency: 'Эффективность',
}

// --- таб «Компетенции»: детализация радара строками ---
const fComp = ref('')
const fCompCat = ref<string | null>(null)
const compRows = computed<(CalibRadarItem & { category: string })[]>(() => {
  const q = fComp.value.trim().toLowerCase()
  const rows: (CalibRadarItem & { category: string })[] = []
  for (const cat of props.pack.radar.categories || []) {
    for (const it of cat.items || []) rows.push({ ...it, category: cat.name })
  }
  return rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q))
    && (!fCompCat.value || r.category === fCompCat.value))
})
const compCategories = computed(() =>
  [...new Set((props.pack.radar.categories || []).map((c) => c.name))])

/** переход к сессии ассесмента сотрудника (Н5: адрес строит роутер) */
function openAssessment() {
  if (!props.pack.assessmentSession) return
  void router.push(`/staff/${props.pack.employee.id}/comp?session=${props.pack.assessmentSession.id}`)
}
</script>

<style scoped>
.insights { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.ins-card { border: 1px solid var(--t-border); border-radius: 8px; padding: 12px; }
.rec-row { display: flex; gap: 14px; align-items: center; }
.rec-comps { flex: 1; min-width: 0; }
.big-letter { font-size: 2rem; font-weight: 800; }
.comp { display: flex; align-items: center; gap: 8px; margin: 4px 0; font-size: 0.8rem; }
.comp > span:first-child { width: 100px; flex-shrink: 0; }
.comp-bar { flex: 1; height: 8px; background: var(--t-surface-alt); border-radius: 4px; }
.comp-bar > div { height: 100%; background: var(--t-primary-soft); border-radius: 4px; }
.kv { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; }
.ach-list { display: flex; flex-direction: column; }
.ach { border-left: 3px solid var(--t-border-strong); padding: 4px 12px; margin: 8px 0; }
.ach p { margin: 4px 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
</style>

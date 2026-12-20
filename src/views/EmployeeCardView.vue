<template>
  <div class="page" v-if="emp">
    <h1>{{ emp.full_name }}</h1>
    <Tabs :value="activeTab" @update:value="goTab">
      <TabList>
        <!-- «Обзор» — профиль сотрудника: только при праве просмотра (бэк:
             permissions.profile). Исполнителю стороны, которому карточка открыта лишь
             как работа по сессии, вкладка не показывается, карточка открывается на
             «Компетенциях» (change assessment-deep-links-scope) -->
        <Tab v-if="perms.profile" value="overview"><i class="pi pi-id-card" />&nbsp; Обзор</Tab>
        <Tab value="comp"><i class="pi pi-bolt" />&nbsp; Компетенции
          <Badge v-if="compActions" :value="compActions"
                 v-tooltip.top="'Есть действия по сессиям: разметка/подтверждение/утверждение'"
                 data-testid="comp-tab-badge" /></Tab>
        <Tab v-if="perms.pay" value="pay"><i class="pi pi-wallet" />&nbsp; Проплачен­ность</Tab>
        <Tab v-if="perms.efficiency" value="eff"><i class="pi pi-chart-line" />&nbsp; Эффективность</Tab>
        <!-- «Ревью» — себе и держателям права на результаты (бэк: permissions.review):
             исполнителю по разрешению с ролью employee итог ревью закрыт, вкладка
             не предлагается и результата не запрашивает (change competency-assessor-exception) -->
        <Tab v-if="perms.review" value="review"><i class="pi pi-history" />&nbsp; Ревью</Tab>
      </TabList>
      <TabPanels>
        <!-- ОБЗОР -->
        <TabPanel v-if="perms.profile" value="overview">
          <Card style="max-width: 640px">
            <template #title>Профиль</template>
            <template #content>
              <div class="kv"><span>Должность</span><b>{{ emp.position || '—' }}</b></div>
              <div class="kv"><span>Грейд</span><Tag :value="emp.grade" /></div>
              <div class="kv"><span>Подразделение</span><b>{{ emp.org_unit || '—' }}</b></div>
              <div class="kv">
                <span>Лин. рукль</span>
                <b>
                  <router-link v-if="emp.manager && canLinkManagers" :to="`/staff/${emp.manager_id}`"
                               class="person-link">{{ emp.manager }}</router-link>
                  <template v-else>{{ emp.manager || '—' }}</template>
                </b>
              </div>
              <div class="kv">
                <span>Функц. рукль</span>
                <b>
                  <router-link v-if="emp.functional_manager && canLinkManagers"
                               :to="`/staff/${emp.functional_manager_id}`"
                               class="person-link">{{ emp.functional_manager }}</router-link>
                  <template v-else>{{ emp.functional_manager || '—' }}</template>
                </b>
              </div>
              <div class="kv"><span>Дата найма</span><b>{{ emp.hire_date || '—' }}</b></div>
              <div class="kv" v-if="emp.intranet_url"><span>Интранет</span>
                <a :href="emp.intranet_url" target="_blank" class="person-link">
                  профиль <i class="pi pi-external-link" style="font-size:.7rem" /></a>
              </div>
              <template v-if="emp.sensitive">
                <div class="kv"><span>Зарплата (оклад)</span>
                  <b>{{ emp.sensitive.salary.toLocaleString('ru') }} ₽</b></div>
                <div class="kv"><span>Премия УУ</span>
                  <b>{{ Math.round(emp.sensitive.premium_pct * 100) }}%
                    ({{ Math.round(emp.sensitive.salary * emp.sensitive.premium_pct).toLocaleString('ru') }} ₽)</b></div>
                <div class="kv"><span>Квартальный бонус</span>
                  <b>{{ emp.quarterly_bonus ? emp.quarterly_bonus.toLocaleString('ru') + ' ₽' : '—' }}</b></div>
              </template>
              <!-- «Заменить во всех местах» — администратору: процедура по сотруднику до
                   прихода кадра (change external-hr-events) — превью называет места -->
              <div v-if="isAdmin" class="profile-actions">
                <Button icon="pi pi-refresh" label="Заменить во всех местах" size="small" outlined
                        v-tooltip.top="'Решения системы, где стоит сотрудник, заменяются как при его деактивации — без изменения кадров'"
                        data-testid="employee-replace" @click="replaceVisible = true" />
              </div>
            </template>
          </Card>
          <EmployeeReplaceDialog v-model:visible="replaceVisible"
                                 :employee="emp ? { id: emp.id, full_name: emp.full_name } : null" />
        </TabPanel>

        <TabPanel value="comp">
          <CompetenciesTab :employee-id="String(route.params.id)" :perms="perms"
                           :grade-options="gradeOptions" :grade="emp?.grade || ''"
                           :emp-name="emp?.full_name || ''" />
        </TabPanel>

        <TabPanel v-if="perms.pay" value="pay">
          <PayTab :card="emp" />
        </TabPanel>

        <TabPanel v-if="perms.efficiency" value="eff">
          <EfficiencyTab :card="emp" :perms="perms" :eff-labels="effLabels" />
        </TabPanel>

        <TabPanel v-if="perms.review" value="review">
          <ReviewTab :employee-id="String(route.params.id)" :limits="limits"
                     @save-self-edit="saveSelfEdit" />
        </TabPanel>
      </TabPanels>
    </Tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Badge from 'primevue/badge'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import CompetenciesTab from '../components/CompetenciesTab.vue'
import EfficiencyTab from '../components/EfficiencyTab.vue'
import EmployeeReplaceDialog from '../components/EmployeeReplaceDialog.vue'
import PayTab from '../components/PayTab.vue'
import ReviewTab from '../components/ReviewTab.vue'
import { reviewsApi, staffApi, assignmentsApi } from '../api/endpoints'
import type { PublicSettings } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { isActiveCycle } from '../domain/cycle'
import { usePageLabel } from '../composables/usePageLabel'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const auth = useAuth()
const emp = ref<any>(null)
// подпись страницы для крошек каркаса («Perf Review › Сотрудники › ФИО»)
const pageLabel = usePageLabel()
const perms = ref<any>({})
const cycles = ref<any[]>([])
const limits = ref<any>({ self_min_ach: 2, self_max_ach: 4, self_max_chars: 300 })
const gradeOptions = ref<{ label: string; value: string }[]>([])
const effLabels = ref<Record<string, string>>({})
/** мои действия по ассесментам этого сотрудника (маркер вкладки) */
const compActions = ref(0)

const canLinkManagers = computed(() => perms.value.is_manager_view || perms.value.is_self)

/** «Заменить во всех местах» — действие администратора (суперпользователь на сервере) */
const isAdmin = computed(() => auth.me?.role === 'admin')
const replaceVisible = ref(false)

/** вкладки карточки — маршруты: рефреш/прямая ссылка сохраняют вкладку */
const activeTab = computed(() => String(route.params.tab || 'overview'))
function goTab(tab: string | number) {
  const id = String(route.params.id)
  if (String(tab) !== activeTab.value) router.push(`/staff/${id}/${tab}`)
}

/** Ссылка на сессию (`?session=N` — запуски, реестры, уведомления) открывает
 *  карточку там, где сессия видна: на «Компетенциях». Без этого она приводила на
 *  «Обзор» без следа сессии. Вкладки меняются адресом уже без параметра (goTab),
 *  поэтому назад не возвращает. */
watch([activeTab, () => route.query.session], ([tab, sid]) => {
  if (typeof sid === 'string' && sid && tab !== 'comp') {
    router.replace(`/staff/${route.params.id}/comp?session=${sid}`)
  }
}, { immediate: true })

async function load() {
  const id = String(route.params.id)
  const pub = await reviewsApi.publicSettings()
  limits.value = pub
  gradeOptions.value = (pub.grades || []).map((g: string, i: number) => ({ label: `${g} · ${i + 1}`, value: g }))
  effLabels.value = pub.eff_param_labels || {}
  emp.value = await staffApi.card(id)
  pageLabel.set(emp.value.full_name)
  perms.value = emp.value.permissions || {}
  // без права просмотра профиля карточка живёт на «Компетенциях» — работа по сессии
  if (!perms.value.profile && activeTab.value === 'overview')
    router.replace(`/staff/${id}/comp`)
  cycles.value = await reviewsApi.cycles()
  await loadActions()
}

/** Маркер вкладки «Компетенции»: мои открытые задания по этому сотруднику.
 *  Обновляется и по сигналу действий сессии (подтверждение, утверждение, возврат),
 *  иначе бейдж оставался висеть после «Завершить» и «Утвердить». */
async function loadActions() {
  const id = String(route.params.id)
  try {
    const mine = await assignmentsApi.mine()
    compActions.value = mine.filter((a) =>
      ['pending', 'notified'].includes(a.status)
      && ['competency-self', 'competency-manager', 'assessment-approval'].includes(a.kind)
      && a.subject?.id === Number(id)).length
  } catch { compActions.value = 0 }
}

onMounted(() => window.addEventListener('prtool:refresh-unread', loadActions))
onBeforeUnmount(() => window.removeEventListener('prtool:refresh-unread', loadActions))
onMounted(load)
// переход по ссылке руководителя (/staff/9 → /staff/5) реиспользует компонент — перезагружаем данные
watch(() => route.params.id, (id) => { if (id) load() })

/** Сигнал из ReviewTab: правка селф-ревью уходит активным циклом. */
async function saveSelfEdit(draft: { text: string; self_rating?: string | null }[]) {
  const active = cycles.value.find((c: any) => isActiveCycle(c.stage))
  if (!active) return
  try {
    await reviewsApi.saveSelf({
      cycle_id: active.id, achievements: draft, submit: true,
    })
    toast.add({ severity: 'success', summary: 'Селф-ревью обновлено', life: 4000 })
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  }
}
</script>

<style scoped>
.kv { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0; border-bottom: 1px dashed var(--t-border); }
.kv span { color: var(--t-text-subtle); flex-shrink: 0; }
.person-link { color: var(--t-primary); text-decoration: none; }
.person-link:hover { text-decoration: underline; }
.profile-actions { display: flex; justify-content: flex-start; padding-top: 12px; }
</style>

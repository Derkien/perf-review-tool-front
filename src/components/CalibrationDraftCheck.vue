<template>
  <!-- Шаг «Проверка»: находки списком — блокирующие красным, предупреждения
       янтарным; у каждой — быстрые действия на месте (К.3: «давай быстрые экшены
       напротив этих проблем»): показать сотрудников, убрать из черновика,
       к параметрам. Число-состава — ссылкой на отфильтрованный список (Т5). -->
  <div data-testid="draft-check">
    <Message v-if="!check.blockers.length && !check.warnings.length" severity="success"
             data-testid="draft-check-clean" :sticky="true">
      Проблем нет: каждый сотрудник ровно в одной сессии, у каждого бакета есть ведущий,
      дата, калибруемые и участники.
    </Message>

    <template v-if="check.blockers.length">
      <h2 class="group-title danger">Блокирующие — запуск закрыт ({{ check.blockers.length }})</h2>
      <Message v-for="p in check.blockers" :key="p.code + textOf(p)" severity="error" :sticky="true"
               class="finding" :data-testid="`draft-check-blocker-${p.code}`">
        <span class="finding-text">{{ p.text }}</span>
        <span class="finding-actions">
          <Button v-if="problemEmployees(p).length" icon="pi pi-list" label="Показать" text size="small"
                  severity="contrast" :aria-label="`Показать ${p.count}`"
                  v-tooltip.top="'Показать сотрудников на шаге «Состав»'"
                  :data-testid="`draft-check-show-${p.code}`" @click="$emit('showEmployees', problemEmployees(p))" />
          <Button v-if="canExclude(p)" icon="pi pi-user-minus" label="Убрать" text size="small"
                  severity="danger" aria-label="Убрать из черновика"
                  v-tooltip.top="'Исключить этих сотрудников из черновика'"
                  :data-testid="`draft-check-exclude-${p.code}`" @click="$emit('excludeEmployees', problemEmployees(p))" />
          <Button v-if="problemBuckets(p).length" icon="pi pi-arrow-right" label="К параметрам"
                  text size="small" severity="contrast" aria-label="К параметрам"
                  v-tooltip.top="'Заполнить дату и ведущего на шаге «Параметры»'"
                  :data-testid="`draft-check-params-${p.code}`" @click="$emit('gotoParams')" />
        </span>
      </Message>
    </template>

    <template v-if="check.warnings.length">
      <h2 class="group-title warn">Предупреждения ({{ check.warnings.length }})</h2>
      <Message v-for="p in check.warnings" :key="p.code" severity="warn" :sticky="true"
               class="finding" :data-testid="`draft-check-warning-${p.code}`">
        <span class="finding-text">{{ p.text }}</span>
        <span class="finding-actions">
          <Button v-if="problemEmployees(p).length" icon="pi pi-list" label="Показать" text size="small"
                  severity="contrast" :aria-label="`Показать ${p.count}`"
                  v-tooltip.top="'Показать сотрудников на шаге «Состав»'"
                  :data-testid="`draft-check-show-${p.code}`" @click="$emit('showEmployees', problemEmployees(p))" />
        </span>
      </Message>
    </template>

    <p class="muted small" style="margin-bottom: 0">
      «Убрать» исключает сотрудников из черновика (вернуть — шаг «Состав», блок «Исключены»).
      Запуск доступен, когда блокирующих проблем нет.
    </p>
  </div>
</template>

<script setup lang="ts">
import Button from 'primevue/button'
import Message from 'primevue/message'
import { problemBuckets, problemEmployees } from '../domain/calibration'
import type { CalibCheck, CalibProblem } from '../domain/calibration'

defineProps<{ check: CalibCheck }>()

defineEmits<{
  (e: 'showEmployees', ids: number[]): void
  (e: 'excludeEmployees', ids: number[]): void
  (e: 'gotoParams'): void
}>()

/** «Убрать» предлагается там, где исключение решает проблему: дубли, вне цикла,
 *  занят в открытой сессии. Отсутствие руководителей — не лечится исключением. */
function canExclude(p: CalibProblem): boolean {
  return problemEmployees(p).length > 0
    && ['duplicate_bucket_employees', 'not_in_cycle', 'already_in_open_session'].includes(p.code)
}

function textOf(p: CalibProblem): string {
  return problemBuckets(p).join(',') || String(p.count)
}
</script>

<style scoped>
.group-title { font-size: 1rem; margin: 14px 0 8px; }
.group-title.danger { color: var(--t-danger-strong); }
.group-title.warn { color: var(--t-warn-strong); }
.finding { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
.finding-text { flex: 1; }
.finding-actions { display: flex; gap: 4px; flex-shrink: 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
</style>

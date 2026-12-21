<template>
  <!-- «Что происходит на стадии»: описание и «кто что делает» — гайд с сервера
       (GET /reviews/cycles/{id}/guide). Без гайда карточка не пустая: грузится —
       строка состояния; не загрузился — текст ошибки и «Повторить» -->
  <section v-if="guide" class="block" data-testid="cycle-guide">
    <h3>Что происходит на стадии</h3>
    <p style="margin:0 0 8px">{{ guide.description }}</p>
    <ul class="who">
      <li v-for="line in guide.who_does_what" :key="line">{{ line }}</li>
    </ul>
  </section>
  <section v-else-if="failed" class="block" data-testid="cycle-guide-failed">
    <h3>Что происходит на стадии</h3>
    <p class="muted small" style="margin:0 0 8px">
      Гайд стадии не загрузился — карточка работает, описания пока нет.
    </p>
    <Button label="Повторить" size="small" text icon="pi pi-refresh"
            data-testid="cycle-guide-retry" @click="$emit('retry')" />
  </section>
  <p v-else class="muted small" data-testid="cycle-guide-loading" style="margin:0">
    Гайд стадии загружается…
  </p>
</template>

<script setup lang="ts">
import Button from 'primevue/button'

/** Ответ guide-эндпоинта (контракт Г). workbench рисует CycleLaunchCard
 *  («С чем работает администратор»): пункт виден по perm (пуст — всем). */
export type CycleGuideWorkbench = { title: string; route: string; perm: string | null; count: number | null }
export type CycleGuide = {
  stage: string
  stage_label: string
  description: string
  who_does_what: string[]
  workbench: CycleGuideWorkbench[]
}

defineProps<{ guide: CycleGuide | null; failed?: boolean }>()
defineEmits<{ (e: 'retry'): void }>()
</script>

<style scoped>
.who { margin: 0; padding-left: 18px; }
.who li { margin: 2px 0; }
.block { border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3); background: var(--t-surface); }
.block h3 { margin: 0 0 8px; font-size: 1rem; }
</style>

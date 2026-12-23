<template>
  <Transition name="mass-bar">
    <div v-if="count > 0" class="mass-bar" role="toolbar" aria-label="Действия с выбранными">
      <span class="mass-count">выбрано: <b>{{ count }}</b></span>
      <!-- единый фреймворк таблиц: слот действий; без слота — домен участников цикла -->
      <slot>
        <Button v-if="canExclude" label="Исключить из цикла" size="small" severity="danger"
                text :loading="busy" @click="$emit('exclude')" />
        <Button v-if="canInclude" label="Вернуть в цикл" size="small" severity="success"
                text :loading="busy" @click="$emit('include')" />
        <Button v-if="canBroadcast" label="Уведомить" size="small" severity="info" text
                :loading="busy" @click="$emit('notify')" />
        <Button v-if="canSend" label="Отправить задания на оценку" size="small"
                severity="secondary" :disabled="!sendWindow" :loading="busy"
                v-tooltip.top="{ value: sendTooltip, class: 'tip-wide' }" @click="$emit('send')" />
      </slot>
      <Button label="Снять выбор" size="small" text @click="$emit('clear')" />
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import { sendWindowClosedReason } from '../domain/cycle'

const props = defineProps<{
  count: number
  busy?: boolean
  /** среди выбранных есть участники цикла — доступны исключить/уведомить/отправить */
  canExclude?: boolean
  /** среди выбранных есть исключённые — доступен возврат */
  canInclude?: boolean
  canBroadcast?: boolean
  canSend?: boolean
  sendWindow?: boolean
  /** стадия цикла — пояснение закрытого окна рассылки словами */
  stage?: string | null
}>()

defineEmits<{ (e: 'exclude'): void; (e: 'include'): void; (e: 'notify'): void
  (e: 'send'): void; (e: 'clear'): void }>()

// без скобок: тултип — vue-выражение, скобки ломают его парсер
const sendTooltip = computed(() => props.sendWindow
  ? 'По итоговому набору пиров: новые задания + напоминания несдавшим'
  : sendWindowClosedReason(props.stage))
</script>

<style scoped>
/* плавающая панель над таблицей: не меняет вёрстку фильтров, без скачков */
.mass-bar {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: 22px; z-index: 30;
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  background: var(--t-ink); color: var(--t-on-ink); border-radius: 14px;
  padding: 10px 16px; box-shadow: 0 12px 32px rgba(var(--t-shadow-rgb), .35);
  max-width: min(96vw, 860px);
}
.mass-count { font-size: 0.86rem; margin-right: 6px; white-space: nowrap; }
.mass-bar :deep(.p-button-text) { color: var(--t-on-ink); }
.mass-bar :deep(.p-button-text:hover) { background: var(--t-ink-2); color: var(--t-on-color); }
.mass-bar :deep(.p-button.p-button-text:disabled) { color: var(--t-text-subtle); }
.mass-bar-enter-active, .mass-bar-leave-active { transition: all .18s ease; }
.mass-bar-enter-from, .mass-bar-leave-to { opacity: 0; transform: translateX(-50%) translateY(12px); }
</style>

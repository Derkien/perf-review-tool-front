<template>
  <Toast />
  <router-view />
</template>

<style>
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: var(--p-surface-100, #f4f4f5);
}
h1 { font-size: 1.35rem; margin: 0 0 12px; }
h2 { font-size: 1.05rem; margin: 16px 0 8px; }
.page { padding: 16px 20px 40px; }
.muted { color: var(--p-text-muted-color, #6b7280); font-size: 0.85rem; }
.p-card { border-radius: 10px; }
/* широкая подсказка (v-tooltip="{ value, class: 'tip-wide' }"): длинные тексты — история
   продлений; стандартные 12.5rem темы рвут даты посередине */
.p-tooltip.tip-wide { max-width: 30rem; }
/* журнал — единый паттерн (02-TABLES §«Журналы»): панель с шапкой — название слева,
   действие справа в том же ряду, описание под названием; ниже — таблица */
.journal + .journal { margin-top: 18px; }
.journal-head { display: flex; align-items: flex-start; justify-content: space-between;
  gap: 12px; margin-bottom: 8px; }
.journal-title { margin: 0; }
.journal-note { margin: 2px 0 0; }
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import Toast from 'primevue/toast'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
function onApiError(e: Event) {
  const { message, url } = (e as CustomEvent).detail || {}
  toast.add({
    severity: 'error',
    summary: 'Ошибка запроса' + (url ? ` (${url})` : ''),
    detail: String(message || '').slice(0, 300),
    life: 5000,
  })
}
onMounted(() => {
  document.getElementById('fatal-error')?.remove()
  window.addEventListener('prtool:api-error', onApiError)
})
onBeforeUnmount(() => window.removeEventListener('prtool:api-error', onApiError))
</script>

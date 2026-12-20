<template>
  <Toast />
  <router-view />
</template>

<style>
/* цветовая схема (поля, списки, полосы прокрутки) и токены — в theme.css по теме
   оформления (openspec: app-color-scheme-toggle) */
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: var(--t-surface-alt);
}
h1 { font-size: 1.35rem; margin: 0 0 12px; }
h2 { font-size: 1.05rem; margin: 16px 0 8px; }
.page { padding: 16px 20px 40px; }
.muted { color: var(--t-text-subtle); font-size: 0.85rem; }
.p-card { border-radius: 10px; }
/* сообщение (PrimeVue Message) — блок с рамкой и подложкой: текст не ближе 12 px к границе
   (03-UI-DESIGN §6), у темы 8/12 px. Правило глобальное — сообщения есть на каждом экране;
   специфичность выше темы: стили темы подключаются в head позже бандла */
.p-message .p-message-content { padding: var(--sp-3) var(--sp-4); }
/* диалог помещается в окно на любом экране (openspec: adaptive-layout, ui-rules-guard
   «Окно — в границах экрана»): не шире 94% экрана (гон окон меряет bbox при 390 и 1280),
   не выше окна, содержимое прокручивается внутри — кнопки действий достижимы.
   Одно глобальное правило вместо правки ширины в каждом из 17 окон; окна без своего
   maxWidth (отметки сессии, пиры) у 96vw рисовали 369 px при 390 — 94,6% экрана */
.p-dialog { max-width: 94vw; max-height: 92dvh; }
.p-dialog-content { overflow: auto; }
/* широкая подсказка (v-tooltip="{ value, class: 'tip-wide' }"): длинные тексты — история
   продлений; стандартные 12.5rem темы рвут даты посередине */
.p-tooltip.tip-wide { max-width: 30rem; }
/* строка таблицы «требует внимания» (строка «Матриц», версия и строки реестра):
   сюда ведут значок админки и ссылка «требует замены». Правило глобальное —
   диалог реестра телепортируется в body, scoped-стиль карточки его не доставал
   (поймано по кадру e2e: класс на строке был, подсветки не было) */
tr.row-attention > td { background: var(--t-warn-tint); }
/* журнал — единый паттерн (02-TABLES §«Журналы»): панель с шапкой — название слева,
   действие справа в том же ряду, описание под названием; ниже — таблица */
.journal + .journal { margin-top: 18px; }
.journal-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between;
  gap: 12px; margin-bottom: 8px; }
/* действие справа — одним рядом: сжимается длинное описание, а не подпись кнопки
   (кадр e2e 20.12: «Добавить / ставку» в две строки); на узком экране действие —
   следующей строкой */
.journal-head > :not(:first-child) { flex-shrink: 0; white-space: nowrap; }
.journal-title { margin: 0; }
.journal-note { margin: 2px 0 0; }
/* попап у значка схем стейт-машин (схема цикла, графики машин): попап свой,
   абсолютный, в корне схемы — PrimeVue Popover к SVG-элементам не привязывается */
.wf-pop {
  position: absolute; z-index: 20; background: var(--t-surface); border: 1px solid var(--t-border);
  border-radius: 10px; box-shadow: 0 8px 24px rgba(var(--t-shadow-rgb), .16);
  padding: 12px 14px; display: flex; flex-direction: column; gap: 8px;
}
.wf-pop-x {
  position: absolute; top: 6px; right: 8px; border: none; background: none;
  font-size: 18px; line-height: 1; color: var(--t-text-faint); cursor: pointer;
}
.wf-pop-x:hover { color: var(--t-text-muted); }
.wf-pop-head { display: flex; align-items: center; gap: 8px; padding-right: 20px; flex-wrap: wrap; }
.wf-pop-desc { margin: 0; font-size: 0.85rem; white-space: pre-wrap; }
.wf-pop-tr { display: flex; gap: 8px; font-size: 0.84rem; align-items: flex-start; }
.wf-pop-tr > i { color: var(--t-primary); margin-top: 3px; }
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

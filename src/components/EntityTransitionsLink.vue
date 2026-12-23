<template>
  <!-- Ссылка «Переходы» у сущности (Н12, приказ 22.12 order:89): одна на все карточки —
       проверяет право чтения журнала (без права ссылки нет) и открывает окно переходов,
       не страницу. Подпись — именем окна: «История →» зовётся только страница-агрегат
       сессии (заказчик 23.12: «то страница, то модалка… определись уже, либо так, либо так») -->
  <button v-if="auth.can('ROLE_R_AUDIT')" type="button" class="ulink" :class="{ small }"
          :data-testid="testid" @click="openTransitions(to)">{{ label }}</button>
</template>

<script setup lang="ts">
import { useAuth } from '../stores/auth'
import { useEntityTransitions, type EntityTransitionsRequest } from '../composables/useEntityTransitions'

withDefaults(defineProps<{
  to: EntityTransitionsRequest
  label?: string
  small?: boolean
  testid?: string
}>(), { label: 'Переходы →', small: false, testid: 'entity-transitions-link' })

const auth = useAuth()
const { open: openTransitions } = useEntityTransitions()
</script>

<style scoped>
button.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit;
  text-align: left; color: var(--t-primary); text-decoration: none; }
button.ulink:hover { text-decoration: underline; }
.small { font-size: 0.82rem; }
</style>

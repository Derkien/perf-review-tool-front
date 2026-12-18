<template>
  <div class="row-actions">
    <!-- профиль — только когда он смотрящему открыт: без права клик вёл на пустую
         карточку (change assessment-deep-links-scope; вердикт — can_view_profile сервера) -->
    <Button v-if="canViewProfile" icon="pi pi-user" size="small" text rounded aria-label="Профиль сотрудника"
            v-tooltip.top="'Профиль сотрудника'" data-testid="staff-act-profile"
            @click.stop="$emit('profile')" />
    <Button icon="pi pi-users" size="small" text rounded severity="success"
            aria-label="Пиры сотрудника" v-tooltip.top="'Пиры сотрудника'"
            data-testid="staff-act-peers" @click.stop="$emit('peers')" />
    <Button v-if="canBroadcast" icon="pi pi-megaphone" size="small" text rounded
            severity="info" aria-label="Уведомить" v-tooltip.top="'Уведомить'"
            data-testid="staff-act-notify" @click.stop="$emit('notify')" />
    <Button v-if="canSend && sendWindow" icon="pi pi-send" size="small" text rounded
            severity="warn" aria-label="Отправить задания" v-tooltip.top="sendTooltip"
            data-testid="staff-act-send" @click.stop="$emit('send')" />
    <!-- исключить/вернуть: иконка меняется по актуальному состоянию в цикле -->
    <Button v-if="canToggleCycle" :icon="excluded ? 'pi pi-user-plus' : 'pi pi-ban'"
            size="small" text rounded :severity="excluded ? 'success' : 'danger'"
            :aria-label="excluded ? 'Вернуть в цикл' : 'Исключить из цикла'"
            v-tooltip.top="excluded ? 'Вернуть в цикл' : 'Исключить из цикла'"
            data-testid="staff-act-cycle" @click.stop="$emit('toggle-cycle')" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'

const props = defineProps<{
  excluded: boolean
  canToggleCycle: boolean
  canBroadcast: boolean
  canSend: boolean
  sendWindow: boolean
  canViewProfile: boolean
  stageLabel?: string
}>()

defineEmits<{ (e: 'profile'): void; (e: 'peers'): void; (e: 'notify'): void
  (e: 'send'): void; (e: 'toggle-cycle'): void }>()

// без скобок: тултип — vue-выражение, скобки ломают его парсер
const sendTooltip = computed(() =>
  props.sendWindow ? 'Отправить задания на оценку этому сотруднику'
    : `Окно стадий закрыто — ${props.stageLabel || '—'}`)
</script>

<style scoped>
.row-actions { display: flex; gap: 6px; align-items: center; }
</style>

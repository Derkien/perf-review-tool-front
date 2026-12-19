<template>
  <!-- переключатель темы в шапке (openspec: app-color-scheme-toggle): кнопка с иконкой
       действующей темы, в панели — три варианта списком, текущий отмечен -->
  <button type="button" class="topbar-btn" data-testid="theme-toggle" aria-label="Тема оформления"
          :aria-expanded="visible" aria-haspopup="listbox" v-tooltip.bottom="currentLabel"
          @click="toggle">
    <i :class="isDark ? 'pi pi-moon' : 'pi pi-sun'" />
  </button>
  <Popover ref="panel" class="theme-panel" @hide="visible = false">
    <Listbox :model-value="themeChoice" :options="THEME_OPTIONS" option-label="label" option-value="value"
             data-key="value" data-testid="theme-options" aria-label="Тема оформления"
              @update:model-value="pick">
      <template #option="slot">
        <div class="theme-option" :data-testid="`theme-${slot.option.value}`">
          <i :class="slot.option.icon" />
          <span>{{ slot.option.label }}</span>
          <i v-if="slot.option.value === themeChoice" class="pi pi-check theme-current" />
        </div>
      </template>
    </Listbox>
  </Popover>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import Listbox from 'primevue/listbox'
import Popover from 'primevue/popover'
import { THEME_OPTIONS, isDark, setTheme, themeChoice, type ThemeChoice } from '../composables/useTheme'

const panel = ref<InstanceType<typeof Popover> | null>(null)
const visible = ref(false)
const currentLabel = computed(() => `Тема оформления: ${
  THEME_OPTIONS.find((o) => o.value === themeChoice.value)?.label}`)

function toggle(e: Event) {
  panel.value?.toggle(e)
  visible.value = !visible.value
}

function pick(value: ThemeChoice) {
  setTheme(value)
  panel.value?.hide()
}
</script>

<style scoped>
.theme-panel { padding: 4px; }
.theme-panel :deep(.p-listbox) { border: none; min-width: 200px; padding: 0; }
.theme-panel :deep(.p-listbox-option) { border-radius: 8px; }
.theme-option { display: flex; align-items: center; gap: 10px; }
.theme-option > i:first-child { color: var(--t-primary); }
.theme-current { margin-left: auto; color: var(--t-primary); }
</style>

<template>
  <span class="block-info" data-testid="launch-block">
    {{ block.text }}
    <!-- открытая сессия — в карточку её запуска -->
    <router-link v-if="block.code === 'open_session' && block.launch_id"
                 :to="`/admin/reassessment/${block.launch_id}`" class="ulink"
                 :data-testid="`launch-block-session-${block.session_id}`">к запуску #{{ block.launch_id }} →</router-link>
    <!-- нет ответственного — в карточку матрицы, реестр ответственных версии
         открывается в ней сам (query.registry расходуется карточкой) -->
    <template v-if="block.code === 'no_executors'">
      <router-link v-for="t in assignable" :key="t.type_code"
                   :to="`/admin/schemas/${t.version_id}?registry=${t.version_id}`" class="ulink"
                   :data-testid="`launch-block-assign-${t.type_code}`">
        назначить ответственного за {{ t.type_name.toLowerCase() }} →
      </router-link>
    </template>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { LaunchBlock } from '../api/endpoints'

/** Причина пропуска сотрудника запуском: текст бэкенда и ссылка туда, где
 *  причина решается (change assessment-launch-linkage). */
const props = defineProps<{ block: LaunchBlock }>()
/** типы без ответственного, у которых известна версия схемы — на неё и ссылаемся */
const assignable = computed(() => (props.block.missing_types || []).filter((t) => t.version_id))
</script>

<style scoped>
.block-info { display: inline; }
.ulink { color: #2563eb; text-decoration: none; margin-left: 6px; white-space: nowrap; }
.ulink:hover { text-decoration: underline; }
</style>

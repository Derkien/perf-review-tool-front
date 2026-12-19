<template>
  <span class="block-info" data-testid="launch-block">
    {{ block.text }}
    <!-- открытая сессия — в карточку её запуска. Ссылки из черновика (мастер
         запуска) и карточки — в соседней вкладке: пользователь не вываливается
         из контекста (заказчик 16.12) -->
    <a v-if="sessionHref" :href="sessionHref" target="_blank" rel="noopener" class="ulink"
       :data-testid="`launch-block-session-${block.session_id}`">к запуску #{{ block.launch_id }} →</a>
    <!-- нет ответственного — в карточку матрицы, реестр ответственных версии
         открывается в ней сам (query.registry расходуется карточкой) -->
    <a v-for="t in assignable" :key="t.type_code" :href="t.href" target="_blank" rel="noopener"
       class="ulink" :data-testid="`launch-block-assign-${t.type_code}`">
      назначить ответственного за {{ t.type_name.toLowerCase() }} →
    </a>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import type { LaunchBlock } from '../api/endpoints'

/** Причина пропуска сотрудника запуском: текст бэкенда и ссылка туда, где
 *  причина решается (change assessment-launch-linkage); каждая — в соседней
 *  вкладке (заказчик 16.12: из черновика не уводим). */
const props = defineProps<{ block: LaunchBlock }>()

const router = useRouter()
/** типы без ответственного, у которых известна версия схемы — на неё и ссылаемся */
const assignable = computed(() => (props.block.missing_types || [])
  .filter((t) => t.version_id)
  .map((t) => ({ ...t,
                 href: router.resolve(`/admin/schemas/${t.version_id}?registry=${t.version_id}`).href })))
const sessionHref = computed(() =>
  props.block.code === 'open_session' && props.block.launch_id
    ? router.resolve(`/admin/reassessment/${props.block.launch_id}`).href
    : null)
</script>

<style scoped>
.block-info { display: inline; }
.ulink { color: var(--t-primary); text-decoration: none; margin-left: 6px; white-space: nowrap; }
.ulink:hover { text-decoration: underline; }
</style>

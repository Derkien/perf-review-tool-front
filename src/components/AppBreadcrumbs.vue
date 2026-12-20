<template>
  <!-- единственная тропа страницы (openspec ui-rules-guard «Хлебные крошки — на каждой
       странице»): «Perf Review › … › текущая страница»; последняя — не ссылка, каждая
       крошка-ссылка ведёт на пункт меню (Н6, гвард G14). Клик по родительской крошке —
       возврат из карточки к списку (useBack): пришли из списка — назад по истории (та же
       запись, фильтры на месте), иначе — по адресу крошки -->
  <nav v-if="items.length > 1" class="crumbs" aria-label="Хлебные крошки" data-testid="breadcrumbs">
    <template v-for="(item, i) in items" :key="i">
      <router-link v-if="item.to && i < items.length - 1" :to="item.to" class="crumb-link"
                   :data-testid="`crumb-${i}`" @click="onCrumbClick($event, item, i)">
        {{ item.label }}
      </router-link>
      <span v-else class="crumb-current" :data-testid="`crumb-${i}`" :title="item.label"
            :aria-current="i === items.length - 1 ? 'page' : undefined">
        {{ item.label }}
      </span>
      <i v-if="i < items.length - 1" class="pi pi-angle-right sep" />
    </template>
  </nav>
</template>

<script setup lang="ts">
import { type PropType } from 'vue'
import { useRouter } from 'vue-router'
import { useBack } from '../composables/useBack'
import type { Crumb } from '../layouts/breadcrumbs'

const props = defineProps({ items: { type: Array as PropType<Crumb[]>, required: true } })

const router = useRouter()

/** родительская крошка — возврат по цепочке входа; переход делает useBack, поэтому
 *  собственную навигацию router-link отменяем */
function onCrumbClick(e: MouseEvent, item: Crumb, i: number) {
  if (!item.to || i !== props.items.length - 2) return
  e.preventDefault()
  useBack(item.to, router)()
}
</script>

<style scoped>
/* без переноса на вторую строку (openspec ui-rules-guard); длинная последняя крошка —
   ellipsis, полное название в title */
.crumbs {
  display: flex; align-items: center; gap: 6px;
  font-size: 0.82rem; margin-bottom: 10px;
  white-space: nowrap; min-width: 0; overflow: hidden;
}
.crumb-link { color: var(--t-text-subtle); text-decoration: none; flex-shrink: 0; }
.crumb-link:hover { text-decoration: underline; }
.crumb-current { color: var(--t-text); overflow: hidden; text-overflow: ellipsis; }
.sep { font-size: 0.7rem; color: var(--t-separator); flex-shrink: 0; }
/* узкий экран: первая и последняя крошки (openspec ui-rules-guard) */
@media (max-width: 800px) {
  .crumbs > *:not(:first-child):not(:nth-last-child(-n + 2)) { display: none; }
}
</style>

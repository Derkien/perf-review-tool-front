<template>
  <!-- Раздел «Журнал переходов» (openspec entity-state-transitions-journal, D19):
       только журнал — схемы машин живут в разделе «Схемы переходов». Заголовок несёт
       страница админки. Адрес с типом и номером сущности — ссылка из окна переходов:
       журнал сужен до неё, снятие чипа возвращает журнал её типа. Панели админки живут
       в DOM одновременно: контент — только пока раздел активен; без права чтения журнала
       панель молчит (меню раздел не предлагает, прямой адрес — это чужой URL) -->
  <div v-if="active">
    <TransitionsJournal :title="null" :entity-type="entity?.type" :entity-id="entity?.id ?? null"
                        @clear-entity="clearEntity" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TransitionsJournal from './TransitionsJournal.vue'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()

const active = computed(() =>
  route.params?.section === 'transitions-journal' && auth.can('ROLE_R_AUDIT'))

// сужение до сущности — только парой «тип + номер»: номер без типа неоднозначен
// (номера разных сущностей пересекаются)
const entity = computed(() => {
  const id = String(route.query?.entity_id || '')
  const type = String(route.query?.entity_type || '')
  return /^\d+$/.test(id) && /^\w+$/.test(type) ? { type, id: Number(id) } : null
})
function clearEntity() {
  void router.replace({ query: { ...route.query, entity_type: undefined, entity_id: undefined } })
}
</script>

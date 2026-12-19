<template>
  <!-- возврат на доработку утверждающим/админом (change 3 v4): выбираются стороны
       исполнителей — от оценки одного типа до самооценки; общий комментарий обязателен -->
  <Dialog v-model:visible="visible" modal header="Вернуть на доработку"
          style="width: 540px" data-testid="return-dialog">
    <div class="return-form">
      <div class="kv"><span>Сессия</span><b>#{{ sessionId }}<template v-if="employeeName"> · {{ employeeName }}</template></b></div>
      <div class="muted small">Что вернуть в работу:</div>
      <label v-for="o in options" :key="o.key" class="side-opt" :data-testid="`return-side-${o.key}`">
        <Checkbox v-model="picked" :value="o.key" :input-id="`side-${o.key}`" />
        <span>{{ o.label }}</span>
      </label>
      <label>Комментарий (обязателен)
        <Textarea v-model="comment" rows="3" class="w100"
                  placeholder="Что нужно доработать — увидят исполнители сторон" />
      </label>
      <p class="muted small" style="margin: 0">
        Сессия снова «в работе»; остальные стороны остаются подтверждёнными.
      </p>
      <Button label="Вернуть" severity="warn" :loading="busy"
              :disabled="!picked.length || !comment.trim()" data-testid="return-confirm"
              @click="submit" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import { competenciesApi } from '../api/endpoints'

const props = defineProps<{
  sessionId: number
  /** стороны сессии, доступные для возврата (подтверждённые) */
  sides: { role: 'self' | 'manager'; type_code: string | null; status: string }[]
  /** админу видны назначенные исполнители сторон — подпись рядом со стороной */
  executors?: Record<string, string[]>
  employeeName?: string
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ done: [] }>()

const toast = useToast()
const picked = ref<string[]>([])
const comment = ref('')
const busy = ref(false)

const sideKey = (s: { role: string; type_code: string | null }) =>
  s.role === 'self' ? 'self' : `manager-${s.type_code}`
const options = computed(() => props.sides
  .filter((s) => s.status === 'submitted')
  .map((s) => {
    const key = sideKey(s)
    const who = props.executors?.[key]?.join(', ')
    return {
      key, side: s,
      label: s.role === 'self'
        ? `Самооценка${props.employeeName ? ` — ${props.employeeName}` : ''}`
        : `Оценка · ${s.type_code}${who ? ` — ${who}` : ''}`,
    }
  }))

watch(visible, (open) => {
  if (open) {
    picked.value = options.value.map((o) => o.key)  // по умолчанию — все стороны
    comment.value = ''
  }
})

async function submit() {
  busy.value = true
  try {
    for (const key of picked.value) {
      const side = options.value.find((o) => o.key === key)!.side
      await competenciesApi.returnSessionSide(props.sessionId, side.role,
        side.type_code, comment.value.trim())
    }
    toast.add({ severity: 'success', summary: 'Сессия возвращена на доработку', life: 4000 })
    visible.value = false
    emit('done')
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}
</script>

<style scoped>
.return-form { display: flex; flex-direction: column; gap: 10px; }
.return-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.side-opt { flex-direction: row !important; align-items: center; gap: 8px !important;
  cursor: pointer; padding: 6px 10px; border: 1px solid var(--t-border); border-radius: 8px; }
.kv { display: flex; justify-content: space-between; gap: 10px; font-size: 0.9rem; }
.w100 { width: 100%; box-sizing: border-box; }
.small { font-size: 0.78rem; }
</style>

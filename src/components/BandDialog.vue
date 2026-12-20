<template>
  <!-- Ставка должности (change position-dictionaries): создание (BandIn, должность
       подставлена) и правка (BandPatch — грейд и дата действия не меняются). Содержимое
       окна — формы без загрузки; ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal
          :header="band ? `Ставка: ${band.grade} · ${positionName}` : `Новая ставка — ${positionName}`"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="band-dialog">
    <div class="band-form">
      <label>Грейд
        <InputText v-model="grade" :disabled="!!band" data-testid="band-grade-input" />
      </label>
      <label>Специальность
        <InputText v-model="spec" placeholder="Backend, Python" data-testid="band-spec-input" />
        <span class="muted small">исходная строка из файла: направление и технология через запятую</span>
      </label>
      <div class="pair">
        <label>Код АМТ
          <InputText v-model="amtCode" data-testid="band-amt-code-input" />
        </label>
        <label>Грейд АМТ
          <InputText v-model="amtGrade" data-testid="band-amt-grade-input" />
        </label>
        <label>Квалификация
          <InputText v-model="qualification" data-testid="band-qualification-input" />
        </label>
      </div>
      <div class="pair">
        <label>Min, ₽
          <InputText v-model="min" type="number" data-testid="band-min-input" />
        </label>
        <label>Avg, ₽
          <InputText v-model="avg" type="number" data-testid="band-avg-input" />
        </label>
        <label>Max, ₽
          <InputText v-model="max" type="number" data-testid="band-max-input" />
        </label>
      </div>
      <div class="pair">
        <label>Премия, %
          <InputText v-model="bonus" type="number" placeholder="пусто — нет"
                     data-testid="band-bonus-input" />
        </label>
        <label v-if="!band">Действует с
          <InputText v-model="from" type="date" data-testid="band-from-input" />
        </label>
      </div>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="band-cancel"
              @click="visible = false" />
      <Button :label="band ? 'Сохранить' : 'Добавить'" :loading="busy" :disabled="!canSubmit"
              data-testid="band-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { amtApi, type AmtBandOut, type BandIn, type BandPatch } from '../api/endpoints'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ positionName: string; band: AmtBandOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

// деньги и проценты — строкой (InputText number): пустое поле ≠ ноль (DictionariesTab)
const grade = ref('')
const spec = ref('')
const amtCode = ref('')
const amtGrade = ref('')
const qualification = ref('')
const min = ref('')
const avg = ref('')
const max = ref('')
const bonus = ref('')
const from = ref('')
const busy = ref(false)

const num = (v: string) => (v.trim() === '' ? NaN : Number(v))
const canSubmit = computed(() =>
  grade.value.trim() !== '' && amtCode.value.trim() !== '' && amtGrade.value.trim() !== ''
  && !Number.isNaN(num(min.value)) && !Number.isNaN(num(avg.value)) && !Number.isNaN(num(max.value)))

// каждое открытие — с чистого состояния: поля собраны с той ставки, которую правят
watch(visible, (open) => {
  if (!open) return
  const b = props.band
  grade.value = b?.grade ?? ''
  spec.value = b?.spec ?? ''
  amtCode.value = b?.amt_code ?? ''
  amtGrade.value = b?.amt_grade ?? ''
  qualification.value = b?.qualification ?? ''
  min.value = b ? String(b.min_rub) : ''
  avg.value = b ? String(b.avg_rub) : ''
  max.value = b ? String(b.max_rub) : ''
  bonus.value = b?.bonus_pct == null ? '' : String(b.bonus_pct)
  from.value = '' // дата действия не правится (BandPatch её не содержит), при создании — по выбору
  busy.value = false
}, { immediate: true })

async function submit() {
  if (!canSubmit.value) return
  busy.value = true
  try {
    if (props.band) {
      const patch: BandPatch = {
        spec: spec.value.trim() || null,
        amt_code: amtCode.value.trim(),
        amt_grade: amtGrade.value.trim(),
        qualification: qualification.value.trim() || null,
        min_rub: num(min.value),
        avg_rub: num(avg.value),
        max_rub: num(max.value),
        bonus_pct: bonus.value.trim() === '' ? null : num(bonus.value),
      }
      await amtApi.patchBand(props.band.id, patch)
      toast.add({ severity: 'success', life: 4000, summary: 'Ставка сохранена',
        detail: `${props.band.grade} · ${props.positionName}` })
    } else {
      const body: BandIn = {
        position_name: props.positionName,
        grade: grade.value.trim(),
        spec: spec.value.trim() || null,
        amt_code: amtCode.value.trim(),
        amt_grade: amtGrade.value.trim(),
        qualification: qualification.value.trim() || null,
        min_rub: num(min.value),
        avg_rub: num(avg.value),
        max_rub: num(max.value),
        bonus_pct: bonus.value.trim() === '' ? null : num(bonus.value),
        effective_from: from.value || null,
      }
      await amtApi.createBand(body)
      toast.add({ severity: 'success', life: 4000, summary: 'Ставка добавлена',
        detail: `${body.grade} · ${props.positionName}` })
    }
    visible.value = false
    emit('saved')
  } catch { /* ошибка показана глобальным каналом */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.band-form { display: flex; flex-direction: column; gap: 10px; }
.band-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.pair { display: flex; gap: 10px; }
.pair > label { flex: 1; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>

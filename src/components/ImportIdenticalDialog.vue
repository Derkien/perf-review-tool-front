<template>
  <!-- Файл схем совпал с активными версиями всех пар (приказ 22.12): черновик-дубль
       не создаётся — сервер отвечает «менять нечего» без пакета. Мастер показывает
       этот экран вместо ступеней: скачать активную версию (выгрузка в формате
       импорта) и закрыть. Осознанных дублей через identical-файл нет — один путь -->
  <Dialog :visible="visible" modal header="Файл совпадает с активной версией — менять нечего"
          style="width: 720px" data-testid="import-identical-dialog"
          @update:visible="$emit('update:visible', $event)">
    <p style="margin:0 0 8px">
      Все пары (тип, роль) файла один в один совпадают с активными версиями схем —
      черновик не создан, применять нечего. Дальше делать нечего и не нужно: активная
      версия уже в системе.
    </p>
    <ul class="pairs" data-testid="import-identical-pairs">
      <li v-for="p in pairs" :key="`${p.type_code}-${p.specialty}`">
        <Tag :value="p.type_code" :severity="p.type_code === 'hard' ? 'warn' : 'info'" />
        <b>{{ p.specialty }}</b> — активная v{{ p.active_version }}, пунктов {{ p.items_count }}
        <Button icon="pi pi-download" label="Скачать активную версию" size="small" severity="secondary"
                text :loading="downloading === p.active_id" :data-testid="`import-identical-download-${p.type_code}-${p.specialty}`"
                @click="download(p)" />
      </li>
    </ul>
    <template #footer>
      <Button label="Закрыть" data-testid="import-identical-close" @click="$emit('update:visible', false)" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Tag from 'primevue/tag'
import { competenciesApi, type SchemaDiffPair } from '../api/endpoints'
import { saveBlob, schemaExportFilename } from '../domain/importBatch'

defineProps<{ visible: boolean; pairs: SchemaDiffPair[] }>()
defineEmits<{ 'update:visible': [value: boolean] }>()

const downloading = ref<number | null>(null)

/** активная версия — выгрузкой в формате импорта (тот же файл можно править и
 *  загружать обратно); имя — как у «Скачать текущую схему» в карточке матрицы */
async function download(p: SchemaDiffPair) {
  downloading.value = p.active_id!
  try {
    const blob = await competenciesApi.schemaExport(p.active_id!)
    saveBlob(blob, schemaExportFilename(p.type_code, p.specialty, p.active_version!))
  } catch { /* отказ показал глобальный канал */ } finally { downloading.value = null }
}
</script>

<style scoped>
.pairs { margin: 8px 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
.pairs li { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
</style>

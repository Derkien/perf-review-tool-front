<template>
  <!-- Раздел «Схема оргструктуры» (change org-structure-configurable): уровни —
       справочник-цепочка, наглядно сверху вниз; правка прямо на схеме (имя — по
       карандашу, порядок — стрелками, пустой последний уровень снимается). Справа —
       та же схема на реальных подразделениях: как кадровая книга легла на уровни.
       Уровень подразделения — его глубина в дереве: корень — первый уровень -->
  <div class="org-scheme">
    <p class="muted org-note">
      Уровень подразделения — его глубина в дереве: корень — первый уровень. Названия уровней —
      колонки кадровой книги после «Грейд»: книга строит подразделения по пути. Уровень, где
      уже есть подразделения, снять нельзя.
    </p>
    <div class="scheme-grid">
      <section class="journal" data-testid="org-scheme">
        <div class="journal-head">
          <div>
            <h2 class="journal-title">Схема уровней</h2>
            <p class="muted small journal-note">
              Сверху вниз: каждый следующий вложен в предыдущий. Каждое изменение — в аудите.
            </p>
          </div>
        </div>
        <p v-if="!levels.length" class="muted small" data-testid="org-scheme-empty">
          Уровней нет — добавьте первый.
        </p>
        <ol class="chain">
          <li v-for="(level, i) in levels" :key="level.id" class="level" :data-testid="`org-level-${i}`">
            <span class="level-no">{{ i + 1 }}</span>
            <div class="level-card">
              <InputText v-if="editing === level.id" v-model="draft" size="small" class="w100"
                         :ref="focusInput" aria-label="Название уровня"
                         :data-testid="`org-level-name-${i}`"
                         @keyup.enter="rename(level)" @keyup.esc="editing = null" @blur="rename(level)" />
              <template v-else>
                <b class="level-name">{{ level.name }}</b>
                <Tag :value="`${level.units} ${plural(level.units, 'подразделение', 'подразделения', 'подразделений')}`"
                     severity="secondary" class="level-units" :data-testid="`org-level-units-${i}`" />
                <span class="acts">
                  <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                          aria-label="Переименовать" v-tooltip.top="'Переименовать'"
                          :data-testid="`org-level-edit-${i}`" @click="edit(level)" />
                  <Button icon="pi pi-arrow-up" text rounded size="small" severity="secondary"
                          aria-label="Выше" v-tooltip.top="'Выше'"
                          :disabled="i === 0 || busy" :data-testid="`org-level-up-${i}`"
                          @click="move(level, 'up')" />
                  <Button icon="pi pi-arrow-down" text rounded size="small" severity="secondary"
                          aria-label="Ниже" v-tooltip.top="'Ниже'"
                          :disabled="i === levels.length - 1 || busy" :data-testid="`org-level-down-${i}`"
                          @click="move(level, 'down')" />
                  <!-- снять — только последний уровень и только пустой: на остальных лежат подразделения -->
                  <Button v-if="i === levels.length - 1" icon="pi pi-trash" text rounded size="small"
                          severity="danger" aria-label="Удалить уровень"
                          v-tooltip.top="level.units ? 'Не удаляется: на уровне есть подразделения' : 'Удалить пустой уровень'"
                          :disabled="level.units > 0 || levels.length === 1 || busy"
                          :data-testid="`org-level-remove-${i}`" @click="remove(level)" />
                </span>
              </template>
            </div>
          </li>
        </ol>
        <div class="add-level">
          <InputText v-model="newName" placeholder="Название нового уровня" size="small"
                     data-testid="org-level-new" @keyup.enter="add" />
          <Button label="Добавить уровень" icon="pi pi-plus" size="small" outlined
                  :disabled="!newName.trim() || busy" data-testid="org-level-add" @click="add" />
        </div>
      </section>

      <section class="journal" data-testid="org-scheme-units">
        <div class="journal-head">
          <div>
            <h2 class="journal-title">На реальных подразделениях</h2>
            <p class="muted small journal-note" data-testid="org-scheme-units-note">
              Как кадровая книга легла на схему<template v-if="units.length > SHOWN">
                — показаны первые {{ SHOWN }} из {{ units.length }}</template>.
            </p>
          </div>
        </div>
        <Message v-if="deeper" severity="warn" :closable="false" data-testid="org-scheme-deeper">
          {{ deeper }} {{ plural(deeper, 'подразделение', 'подразделения', 'подразделений') }}
          глубже последнего уровня схемы — добавьте уровень.
        </Message>
        <p v-if="!units.length" class="muted small" data-testid="org-scheme-units-empty">
          Подразделений нет — загрузите кадровую книгу.
        </p>
        <ul class="unit-tree">
          <li v-for="u in shownUnits" :key="u.id" :style="{ paddingLeft: `${(u.level - 1) * 18}px` }">
            <i v-if="u.level > 1" class="pi pi-angle-right unit-branch" />
            <span class="unit-name">{{ u.name }}</span>
            <span class="muted small"> · {{ levelName(u.level) }}</span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { computed, onMounted, ref } from 'vue'
import { staffApi, type OrgLevel } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useOrgUnits } from '../composables/useOrgUnits'
import { plural } from '../domain/plural'

const confirmDialog = useAppConfirm()
const { units, reload } = useOrgUnits()

const levels = ref<OrgLevel[]>([])
const busy = ref(false)
const newName = ref('')
/** какой уровень переименовывается (поле открыто) и его черновик */
const editing = ref<number | null>(null)
const draft = ref('')

/** образец на реальных подразделениях — срез дерева, чтобы схема читалась с одного взгляда */
const SHOWN = 40
const shownUnits = computed(() => [...units.value]
  .sort((a, b) => a.path.localeCompare(b.path, 'ru')).slice(0, SHOWN))
/** подразделения глубже последнего уровня схемы — на них нет колонки в кадровой книге */
const deeper = computed(() => units.value.filter((u) => u.level > levels.value.length).length)

const levelName = (level: number) => levels.value[level - 1]?.name ?? `уровень ${level}`

/** поле переименывания получает фокус при открытии */
function focusInput(el: unknown) {
  const input = (el as { $el?: HTMLInputElement } | null)?.$el
  if (input) input.focus()
}

async function load() {
  levels.value = await staffApi.orgLevels()
}

/** одна правка — один запрос; отказ сервера показан глобально, схема остаётся как была */
async function change(request: () => Promise<unknown>) {
  busy.value = true
  try {
    await request()
    await load()
    await reload()
  } catch { /* ошибка уже показана (единый канал) */ } finally {
    busy.value = false
  }
}

function edit(level: OrgLevel) {
  editing.value = level.id
  draft.value = level.name
}

async function rename(level: OrgLevel) {
  if (editing.value !== level.id) return // повторный blur после Enter
  editing.value = null
  const name = draft.value.trim()
  if (!name || name === level.name) return
  await change(() => staffApi.renameOrgLevel(level.id, name))
}

function move(level: OrgLevel, direction: 'up' | 'down') {
  void change(() => staffApi.moveOrgLevel(level.id, direction))
}

async function add() {
  const name = newName.value.trim()
  if (!name) return
  await change(() => staffApi.addOrgLevel(name))
  newName.value = ''
}

async function remove(level: OrgLevel) {
  const ok = await confirmDialog.ask({
    header: 'Удалить уровень?',
    message: `Уровень «${level.name}» — последний в схеме, подразделений в нём нет. `
      + 'Следующая кадровая книга будет ждать на одну колонку уровней меньше.',
    okLabel: 'Удалить', danger: true,
  })
  // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  await change(() => staffApi.deleteOrgLevel(level.id))
}

onMounted(() => { load().catch(() => undefined) })
</script>

<style scoped>
.org-note { margin: 0 0 12px; max-width: 900px; line-height: 1.45; }
.scheme-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 18px; align-items: start; }
/* цепочка уровней: номер — узел слева, карточка справа, между карточками — звено сверху вниз */
.chain { list-style: none; margin: 0; padding: 0; }
.level { position: relative; display: flex; align-items: center; gap: 14px; }
.level + .level { margin-top: 26px; }
.level + .level::before {
  content: ''; position: absolute; left: 17px; top: -26px; height: 26px;
  border-left: 2px solid var(--t-border-strong);
}
.level + .level::after {
  content: ''; position: absolute; left: 13px; top: -7px; border: 5px solid transparent;
  border-top: 7px solid var(--t-border-strong);
}
.level-no {
  flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
  background: var(--t-primary-tint); color: var(--t-primary); font-weight: 700; font-size: .95rem;
}
.level-card {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  background: var(--t-surface); border: 1px solid var(--t-border); border-radius: 10px;
  padding: 10px 12px; box-shadow: 0 1px 3px rgba(var(--t-shadow-rgb), .12);
}
.level-name { font-size: 1rem; }
.level-units { white-space: nowrap; }
.acts { display: inline-flex; gap: 2px; margin-left: auto; }
.add-level { display: flex; gap: 8px; margin-top: 16px; align-items: center; }
.add-level :deep(.p-inputtext) { width: 280px; max-width: 100%; }
.w100 { width: 100%; }
.unit-tree { list-style: none; margin: 0; padding: 0; }
.unit-tree li { padding-top: 3px; padding-bottom: 3px; }
.unit-branch { margin-right: 4px; color: var(--t-text-faint); }
@media (max-width: 1100px) {
  .scheme-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>

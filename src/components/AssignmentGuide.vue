<template>
  <div class="guide" data-testid="assignment-guide">
    <button class="guide-head" type="button" @click="open = !open">
      <i class="pi pi-info-circle" />
      <span>Как это работает: задания</span>
      <i :class="open ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" class="chev" />
    </button>
    <div v-if="open" class="guide-body">
      <div class="steps">
        <div v-for="(s, i) in steps" :key="i" class="step">
          <div class="step-dot">{{ i + 1 }}</div>
          <div class="step-text"><b>{{ s.title }}</b><div class="muted small">{{ s.text }}</div></div>
        </div>
      </div>
      <!-- «два отдельных события» (К13, заказчик 21.12: «это две уже, два отдельных
           события»): анкета и самооценка — разные задания, хаб говорит это прямо -->
      <div class="branches">
        <div v-for="e in events" :key="e.title" class="branch">
          <i :class="e.icon" /> <b>{{ e.title }}</b>
          <div class="muted small">{{ e.text }}</div>
        </div>
      </div>
      <div class="muted small rule">Анкета self-ревью и самооценка ассессмента — два отдельных задания с разными состояниями: одно не заменяет другое.</div>
      <div class="branches">
        <div v-for="b in branches" :key="b.title" class="branch">
          <i :class="b.icon" /> <b>{{ b.title }}</b>
          <div class="muted small">{{ b.text }}</div>
        </div>
      </div>
      <div class="types">
        <div class="muted small">Типы заданий:</div>
        <div v-for="t in types" :key="t.name" class="type">
          <Tag :value="t.name" severity="info" /> <span class="small">{{ t.desc }}</span>
        </div>
        <div class="type"><Tag value="Обратная связь" severity="secondary" />
          <span class="small muted">скоро — сущности в системе пока нет</span></div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import Tag from 'primevue/tag'

const open = ref(false)

const steps = [
  { title: 'Появляется', text: 'система сама ставит задание: запуск переоценки, старт стадии ревью или назначение пиров' },
  { title: 'Уведомляет', text: 'вам приходит уведомление со ссылкой — клик ведёт прямо к заданию' },
  { title: 'Заполняется', text: 'разметка и комментарий к этапу (до 500 символов), затем «Завершить»; оценка коллеги — в форме задания' },
  { title: 'Закрывается', text: 'подтверждённая сторона закрывает задание; когда все стороны готовы, сессия уходит на утверждение' },
]
const events = [
  { icon: 'pi pi-file-edit', title: 'Анкета self-ревью',
    text: 'ваши достижения; бывает только в цикле performance-ревью: заполняете — руководитель принимает или возвращает с комментарием — принятую анкету оценивают пиры' },
  { icon: 'pi pi-refresh', title: 'Самооценка ассессмента',
    text: 'ваши компетенции (hard/soft); заполняется в сессии ассессмента — в цикле вместе с анкетой и от неё не зависит, в ассессменте без цикла — сразу, анкета пропускается' },
]
const branches = [
  { icon: 'pi pi-undo', title: 'Возврат на доработку', text: 'утверждающий возвращает сторону с комментарием — задание снова появляется в «Требуют действия», комментарий виден в задании' },
  { icon: 'pi pi-hourglass', title: 'Ожидают', text: 'ждут условия или других участников (например, селф-ревью коллеги) — действий от вас не требуют и в счётчик не входят' },
  { icon: 'pi pi-bell', title: 'Напоминания', text: 'о незаполненных заданиях — раз в день, не бесконечно: после потолка напоминаний уходит эскалация руководителю' },
  { icon: 'pi pi-clock', title: 'Просрочено', text: 'задание с истёкшим сроком помечается «просрочено» — его всё ещё можно и нужно заполнить' },
  { icon: 'pi pi-ban', title: 'Отмена', text: 'оператор может отменить задание (например, сотрудник ушёл) — оно исчезает из очереди' },
]
const types = [
  { name: 'Самооценка', desc: 'разметить свои компетенции по активной схеме и прокомментировать' },
  { name: 'Оценка подчинённых', desc: 'руководитель размечает компетенции своей роли (линейный — soft, функциональный — hard) и комментирует' },
  { name: 'Селф-ревью', desc: 'заполнить карточку достижений цикла' },
  { name: 'Оценка коллеги', desc: 'буквы A–E по достижениям и отзыв; руководитель оценивает подчинённого как руководитель, не как коллега-пир' },
]
</script>

<style scoped>
.guide { border: 1px solid var(--t-border); border-radius: 10px; margin-bottom: 14px; background: var(--t-surface-alt-2); }
.guide-head { all: unset; cursor: pointer; display: flex; gap: 8px; align-items: center;
  padding: 10px 14px; font-weight: 600; width: 100%; box-sizing: border-box; }
.guide-head .chev { margin-left: auto; }
.guide-body { padding: 0 14px 14px; }
.steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-bottom: 10px; }
.step { display: flex; gap: 8px; align-items: flex-start; }
.step-dot { flex: none; width: 22px; height: 22px; border-radius: 50%;
  background: var(--t-primary-solid); color: var(--t-on-color); display: flex; align-items: center; justify-content: center;
  font-size: .8rem; font-weight: 700; }
.branches { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 10px; }
.rule { margin-bottom: 10px; }
.branch { border: 1px dashed var(--t-border-strong); border-radius: 8px; padding: 8px 10px; }
.types { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; }
.type { display: flex; gap: 6px; align-items: center; }
.small { font-size: .82rem; }
</style>

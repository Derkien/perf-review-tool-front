import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AssignmentGuide from '../src/components/AssignmentGuide.vue'

/**
 * Гвард К13 (заказчик 21.12: «это две уже, два отдельных события»): гайд заданий
 * в хабе «Оценки» называет оба события — анкету self-ревью (достижения) и
 * самооценку ассессмента (компетенции) — и прямо говорит, что это два отдельных
 * задания; «ачивки» в интерфейсе нет (слово заказчика в стенограмме, не в UI).
 */

async function mounted() {
  const w = mount(AssignmentGuide)
  // гайд раскрывается кликом по шапке
  await w.find('.guide-head').trigger('click')
  return w
}

describe('гайд заданий: «два отдельных события» (К13)', () => {
  it('обе карточки событий на месте: анкета self-ревью и самооценка ассессмента', async () => {
    const w = await mounted()
    const cards = w.findAll('.branches .branch').map((c) => c.find('b').text())
    expect(cards).toContain('Анкета self-ревью')
    expect(cards).toContain('Самооценка ассессмента')
  })

  it('карточка анкеты: достижения, только в цикле, руководитель принимает или возвращает, пиры оценивают', async () => {
    const w = await mounted()
    const card = w.findAll('.branches .branch')
      .find((c) => c.find('b').text() === 'Анкета self-ревью')!
    const text = card.text()
    expect(text).toContain('достижени')
    expect(text).toContain('цикле')
    expect(text).toContain('принимает')
    expect(text).toContain('возвращает')
    expect(text).toContain('пиры')
  })

  it('карточка самооценки: компетенции, сессия ассессмента; в цикле — вместе с анкетой и независимо от неё, без цикла — сразу', async () => {
    const w = await mounted()
    const card = w.findAll('.branches .branch')
      .find((c) => c.find('b').text() === 'Самооценка ассессмента')!
    const text = card.text()
    expect(text).toContain('компетенци')
    expect(text).toContain('сессии ассессмента')
    // порядок «анкета → самооценка» система не держит (оба задания ставит один переход
    // стадии) — гвард не обещает «вслед», только независимость
    expect(text).toContain('вместе с анкетой')
    expect(text).toContain('не зависит')
    expect(text).toContain('сразу')
    expect(text).toContain('пропускается')
  })

  it('строка-правило названа: два отдельных задания с разными состояниями', async () => {
    const w = await mounted()
    expect(w.find('.rule').text()).toContain('два отдельных задания')
    expect(w.find('.rule').text()).toContain('разными состояниями')
  })

  it('слова «ачивка/ачивки» в гайде нет (в UI — «достижения»)', async () => {
    const w = await mounted()
    expect(w.text()).not.toContain('ачивк')
  })
})

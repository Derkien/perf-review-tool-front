import { describe, expect, it } from 'vitest'
import { isSendWindow, sendWindowClosedReason } from '../src/domain/cycle'

// order:80 — рассылка анкет на оценки выполняется переходом «Начать оценки пиров»,
// когда все анкеты приняты; ручная отправка до перехода — конфликт (сервер — тем же текстом)
describe('окно ручной рассылки заданий (order:80)', () => {
  it('ручная рассылка — только после перехода: на сборе ачивок и подготовке её нет', () => {
    expect(isSendWindow('self-review')).toBe(false)
    expect(isSendWindow('preparation')).toBe(false)
    expect(isSendWindow('peer-review')).toBe(true)
    expect(isSendWindow('leader-assessment')).toBe(true)
    expect(isSendWindow(null)).toBe(false)
  })

  it('причина закрытого окна — словами, что делать (order:33)', () => {
    expect(sendWindowClosedReason('self-review')).toBe(
      'Задания рассылает сам переход «Начать оценки пиров».\n\nОн приходит после приёма всех анкет цикла')
    expect(sendWindowClosedReason('calibration')).toBe('Рассылка заданий закрыта на стадии «калибровки»')
    expect(sendWindowClosedReason(null)).toBe('Рассылка заданий закрыта на стадии «—»')
  })
})

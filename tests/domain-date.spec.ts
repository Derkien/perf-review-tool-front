import { describe, expect, it } from 'vitest'
import { localIsoDate } from '../src/domain/date'

// change assessment-session-deadline-extension: единый хелпер ISO-даты из
// локальных компонентов — без зависимости от пояса машины
describe('localIsoDate', () => {
  it('обычная дата', () => {
    expect(localIsoDate(new Date(2030, 5, 15))).toBe('2030-06-15')
  })

  it('границы: одна цифра в дне и месяце дополняется нулём', () => {
    expect(localIsoDate(new Date(2030, 0, 5))).toBe('2030-01-05')
    expect(localIsoDate(new Date(2030, 10, 2))).toBe('2030-11-02')
  })
})

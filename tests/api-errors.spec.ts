import { describe, expect, it } from 'vitest'
import { detailToMessage } from '../src/api/endpoints'

/** Ф1: отказ списком «поле — причина» доходит до пользователя строками
 *  «<field>: <reason>», а не общим заголовком отказа (detailToMessage —
 *  сообщение raise(), единый канал ошибок). */
describe('detailToMessage (сообщение raise по detail ответа)', () => {
  it('errors-список — строки «field: reason» через «; »', () => {
    expect(detailToMessage({
      message: 'черновик: ошибки валидации',
      errors: [
        { field: 'buckets[0].host_user_id', reason: 'ведущего нет среди учётных записей' },
        { field: 'buckets[1].scheduled_at', reason: 'дата и время — в формате ISO' },
      ],
    })).toBe('buckets[0].host_user_id: ведущего нет среди учётных записей; '
             + 'buckets[1].scheduled_at: дата и время — в формате ISO')
  })

  it('пустой errors — прежнее поведение: только message', () => {
    expect(detailToMessage({ message: 'черновик запущен: правка состава закрыта' }))
      .toBe('черновик запущен: правка состава закрыта')
    expect(detailToMessage({ message: 'ок', errors: [] })).toBe('ок')
  })

  it('строка и fastapi-массив — как раньше', () => {
    expect(detailToMessage('сессия ещё не началась')).toBe('сессия ещё не началась')
    expect(detailToMessage([{ loc: ['body', 'letter'], msg: 'unexpected value' }]))
      .toBe('body.letter: unexpected value')
  })

  it('мусор — честный запасной текст', () => {
    expect(detailToMessage(null)).toBe('ошибка запроса')
    expect(detailToMessage(42)).toBe('ошибка запроса')
  })
})

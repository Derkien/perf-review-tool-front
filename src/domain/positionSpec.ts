/**
 * Вид специальности нашей ставки (change position-dictionaries, приказ 21.12):
 * специальность хранится тройкой полей spec_kind / spec_track / spec_tech
 * (вид, специализация, технология) — строкой `spec` её собирает только сервер.
 */

export type SpecKind = 'specialist' | 'flead' | 'lead'

/** вид ставки словами — варианты SelectButton окна ставки */
export const SPEC_KINDS: { value: SpecKind; label: string }[] = [
  { value: 'specialist', label: 'специалист' },
  { value: 'flead', label: 'функц. руководитель' },
  { value: 'lead', label: 'руководитель направления' },
]

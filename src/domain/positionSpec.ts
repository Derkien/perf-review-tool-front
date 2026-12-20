/**
 * Специальность ставки (change position-dictionaries): окно ставки собирает строку
 * `spec` из вида, направления и технологии, а при правке разбирает её обратно.
 * Разбор — зеркало split_spec сервера (app/staff/models.py): приставки «flead,» /
 * «lead,» задают вид, остаток по запятой — направление и технология.
 */

export type SpecKind = 'specialist' | 'flead' | 'lead'

/** вид ставки словами — варианты Select'а окна ставки */
export const SPEC_KINDS: { value: SpecKind; label: string }[] = [
  { value: 'specialist', label: 'специалист' },
  { value: 'flead', label: 'функциональный руководитель' },
  { value: 'lead', label: 'руководитель направления' },
]

export function splitSpec(spec: string | null | undefined): { kind: SpecKind; track: string; tech: string } {
  let kind: SpecKind = 'specialist'
  let rest = (spec ?? '').trim()
  for (const prefix of ['flead', 'lead'] as const) {
    if (rest.toLowerCase().startsWith(prefix)) {
      kind = prefix
      rest = rest.slice(prefix.length).replace(/^[ ,]+/, '')
      break
    }
  }
  const parts = rest.split(',').map((p) => p.trim()).filter(Boolean)
  return { kind, track: parts[0] ?? '', tech: parts[1] ?? '' }
}

/** строка того вида, который разбирает сервер: «flead, Backend, Python» */
export function joinSpec(kind: SpecKind, track: string, tech: string): string {
  const parts = [track.trim(), tech.trim()].filter(Boolean)
  return kind === 'specialist' ? parts.join(', ') : [kind, ...parts].join(', ')
}

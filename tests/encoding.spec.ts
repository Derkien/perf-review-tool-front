import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Мусор кодировки в исходниках: замена U+FFFD, мягкий перенос U+00AD (невидим, но
// уходит в видимый текст и ломает поиск по слову — 21.12 в подписи вкладки),
// осколки двойной кодировки Ã/Â, CJK-вставки (21.12 — в брифе волны). Гвард — по
// всем src: такой текст не должен попадать ни в один файл.
const GARBAGE = /[\uFFFD\u00AD\u00C3\u00C2\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/
const SRC = resolve(__dirname, '../src')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? sources(full) : /\.(vue|ts)$/.test(name) ? [full] : []
  })
}

describe('кодировка исходников', () => {
  it('в src нет мусорных символов (U+FFFD, мягкий перенос, Ã/Â, CJK)', () => {
    const offenders = sources(SRC).filter((f) => GARBAGE.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
})

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// E2e-папка вне tsconfig (типизацию ставит заказчик: нужен @types/node), а
// `playwright test --list` только парсит: файл, зовущий `expect(`/`test(` без
// импорта из '@playwright/test', падает только в прогоне (21.12 — POM
// «Моего ревью»: ReferenceError в первом же выполнении метода). Гвард — по всем
// e2e: каждая функция и тип Playwright, использованные в файле, импортированы.
const E2E = resolve(__dirname, '../e2e')
/** [имя, как ищем использование] — вызов или аннотация типа; `test.expect(` —
 *  обращение через импортированное `test`, не отдельное имя */
const API: [string, RegExp][] = [
  ['expect', /(?<![.\w])expect\(/],
  ['test', /(?<![.\w])test[.(]/],
  ['describe', /(?<![.\w])describe\(/],
  ['beforeEach', /(?<![.\w])beforeEach\(/],
  ['afterEach', /(?<![.\w])afterEach\(/],
  ['beforeAll', /(?<![.\w])beforeAll\(/],
  ['afterAll', /(?<![.\w])afterAll\(/],
  ['Page', /:\s*(readonly\s+)?Page\b/],
  ['Locator', /:\s*(readonly\s+)?Locator\b/],
  ['APIRequestContext', /:\s*APIRequestContext\b/],
]
const IMPORT = /import\s+(type\s+)?\{([^}]*)\}\s+from\s+'@playwright\/test'/g

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? sources(full) : /\.ts$/.test(name) ? [full] : []
  })
}

describe('e2e: импорты Playwright', () => {
  it('использованные expect / test / типы импортированы из @playwright/test', () => {
    const offenders = sources(E2E).flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      const imported = new Set([...text.matchAll(IMPORT)]
        .flatMap((m) => m[2]!.split(',').map((name) => name.trim().replace(/^type\s+/, ''))))
      return API.filter(([name, use]) => use.test(text) && !imported.has(name))
        .map(([name]) => `${file.slice(E2E.length + 1)}: ${name}`)
    })
    expect(offenders).toEqual([])
  })
})

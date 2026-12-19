import { describe, expect, it } from 'vitest'

/** Гон «цвета-литералы — только в источниках токенов» (openspec: app-color-scheme-toggle):
 *  цвет, вписанный в компонент прямо, — это цвет одной темы; во второй он останется
 *  прежним, и тема перестанет быть цельной. Токены — src/theme.css (стили) и src/theme.ts
 *  (диаграммы: ECharts не читает CSS-переменные). Исходники приходят строками на сборке
 *  (import.meta.glob с ?raw) — без node-модулей, которых нет в типах тестов. */
const files = import.meta.glob('../src/**/*.{vue,ts,css}', {
  query: '?raw', eager: true, import: 'default',
}) as Record<string, string>
const SOURCES = new Set(['theme.css', 'theme.ts'])
// hex без букв и цифр после (не «#add» в селекторе id) и rgb/rgba, начинающийся с числа
// (rgba(var(--t-shadow-rgb), …) — токен, не литерал)
const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/

describe('токены темы', () => {
  it('цвета-литералы живут только в источниках токенов', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(files)) {
      if (SOURCES.has(path.split('/').pop()!)) continue
      text.split('\n').forEach((line: string, i: number) => {
        if (LITERAL.test(line)) offenders.push(`${path.slice(3)}:${i + 1}: ${line.trim()}`)
      })
    }
    expect(offenders, 'цвет вне src/theme.css и src/theme.ts — замените на var(--t-…)')
      .toEqual([])
  })

  it('исходники прочитаны — гон не пустой', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100)
    expect(files['../src/App.vue']).toContain('<template>')
  })
})

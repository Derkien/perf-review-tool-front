// Пропущенные тесты из JSON-отчётов Playwright — в итог e2e (scripts/e2e.sh).
// «Итог e2e читать целиком — и skipped» (DEVELOPMENT.md, правила верификации): скип — это
// непроверенная сцена под зелёным итогом. Печатает по строке на тест, код 1, если есть.
//   node scripts/e2e-skips.js <JSON-отчёты…>
import fs from 'node:fs'
import path from 'node:path'

let skipped = 0
const visit = (suite, root) => {
  const file = path.relative(process.cwd(), path.resolve(root, suite.file ?? suite.fileName))
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      if (test.status !== 'skipped') continue
      skipped++
      console.log(`ПРОПУЩЕН: ${file}:${spec.line} ${spec.title}`)
    }
  }
  for (const child of suite.suites ?? []) visit(child, root)
}
for (const report of process.argv.slice(2)) {
  if (!fs.existsSync(report)) continue
  const data = JSON.parse(fs.readFileSync(report, 'utf8'))
  for (const suite of data.suites ?? []) visit(suite, data.config?.rootDir ?? process.cwd())
}
if (skipped) console.log(`e2e: пропущенных тестов — ${skipped} (полный набор — 0 skipped)`)
process.exit(skipped ? 1 : 0)

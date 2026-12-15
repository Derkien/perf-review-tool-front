// Время спеков из JSON-отчётов Playwright — в кэш раскладки e2e по стекам
// (scripts/e2e.sh): строка «спек <TAB> миллисекунды». Спеки, которых не было в отчётах,
// и упавшие (время падения — не время работы: таймаут раздул бы вес) сохраняют прошлый вес.
//   node scripts/e2e-timing.js <файл кэша> <JSON-отчёты…>
import fs from 'node:fs'
import path from 'node:path'

const [cacheFile, ...reports] = process.argv.slice(2)
const weights = {}
try {
  for (const line of fs.readFileSync(cacheFile, 'utf8').split('\n')) {
    const [file, ms] = line.split('\t')
    if (file && Number(ms) > 0) weights[file] = Number(ms)
  }
} catch {
  // кэша ещё нет — первый прогон
}

const passedMs = (t) =>
  (t.results ?? []).filter((r) => r.status === 'passed').reduce((s, r) => s + (r.duration ?? 0), 0)
const msOf = (spec) => (spec.tests ?? []).reduce((sum, t) => sum + passedMs(t), 0)

const seen = {}
const visit = (suite, root) => {
  // в отчёте rootDir — каталог спеков (e2e/), file — имя относительно него; ключ — путь от корня репо
  const file = path.resolve(root, suite.file ?? suite.fileName)
  const name = path.relative(process.cwd(), file)
  for (const spec of suite.specs ?? []) seen[name] = (seen[name] ?? 0) + msOf(spec)
  for (const child of suite.suites ?? []) visit(child, root)
}
for (const report of reports) {
  if (!fs.existsSync(report)) continue
  const data = JSON.parse(fs.readFileSync(report, 'utf8'))
  const root = data.config?.rootDir ?? process.cwd()
  for (const suite of data.suites ?? []) visit(suite, root)
}
for (const [name, ms] of Object.entries(seen)) if (ms > 0) weights[name] = ms
// удалённые спеки из кэша уходят: иначе тянут среднее для спек без замера
for (const [file, ms] of Object.entries(weights)) {
  if (ms > 0 && fs.existsSync(file)) console.log(`${file}\t${Math.round(ms)}`)
}

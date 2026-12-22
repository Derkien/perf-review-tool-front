// Хвост действий упавшего e2e-теста из трейса Playwright (trace.zip, распакованного):
// по каждому файлу трейса — последние N действий без финальных разборок (fixture/hook),
// с параметрами и отметкой, чем закончились (ошибка / без ответа — висит). Память
// «E2E-отладка — trace первым»: по трейсу видно, какой клик висит и какого элемента нет.
//
//   unzip -d "$(mktemp -d /private/tmp/trace.XXXXXX)" "test-results-e2e/stack-0/<тест>/trace.zip"
//   bun run scripts/e2e_trace_tail.ts <каталог trace> [N]
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root: string | undefined = process.argv[2]
const limit = Number(process.argv[3] ?? 20)
if (!root) {
  console.error('usage: bun run scripts/e2e_trace_tail.ts <каталог trace> [N]')
  process.exit(2)
}

type Ev = {
  type?: string
  callId?: string
  class?: string
  method?: string
  title?: string
  startTime?: number
  params?: Record<string, unknown>
  error?: unknown
}

for (const name of readdirSync(root).filter((f) => f.endsWith('.trace')).sort()) {
  const events: Ev[] = readFileSync(join(root, name), 'utf8').split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line) as Ev] : []
    } catch {
      return []
    }
  })
  const after = new Map(events.filter((e) => e.type === 'after').map((e) => [e.callId, e]))
  const steps = events.filter((e) => e.type === 'before' && e.class !== 'Fixture'
    && e.class !== 'Hook' && e.method !== 'test.attach')
  if (!steps.length) continue
  console.log(`== ${name}: действий ${steps.length}`)
  for (const e of steps.slice(-limit)) {
    const done = after.get(e.callId)
    // заголовки запросов не печатаем: авторизация в трейсе есть, в выводе ей не место
    const params = JSON.stringify(Object.fromEntries(Object.entries(e.params ?? {}).filter(([k]) => k !== 'stack' && k !== 'headers')))
    const err = done?.error as { message?: string } | undefined
    const tail = !done ? '  <<< БЕЗ ОТВЕТА (висит)'
      : err ? `  !!! ${(err.message ?? JSON.stringify(err)).slice(0, 200)}` : ''
    const line = `${Math.round(e.startTime ?? 0)}  ${e.title || e.method || '?'} ${params}`
    console.log(line.slice(0, 440) + tail)
  }
}

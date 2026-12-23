// Минимальные объявления Node для статических проверок исходников (tests/ui-lint*):
// @types/node во фронте нет (пакеты ставит заказчик) — когда появится, файл удалить.
declare module 'node:fs' {
  export function readdirSync(path: string): string[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function statSync(path: string): { isDirectory(): boolean }
  export function existsSync(path: string): boolean
}
declare module 'node:path' {
  export function join(...parts: string[]): string
  export function relative(from: string, to: string): string
  export function resolve(...parts: string[]): string
  export function dirname(path: string): string
}
declare const __dirname: string

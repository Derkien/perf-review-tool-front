# perf-review-tool-front — agent instructions

Vue 3 + Vite + TypeScript + PrimeVue (Aura) + ECharts. Типы API генерируются из OpenAPI бэкенда (`types.ts`) — руками их не писать.

## Команды

- Docker: `cd ../perf-review-tool-api && docker compose up -d` → http://localhost:8080 (:8080 отдаёт собранный dist — после правок фронта пересборка `docker compose build front` из api-репо)
- Локально: `npm run dev` (:5173, `/api` проксируется на :8000), `npm run build` (типы + прод-сборка), `npm run test`
- Гейт перед коммитом (обязательно): `npm run check`; типы из схемы: `npm run api:types`; UI e2e (Playwright, эфемерные стеки — live не трогает): `npm run test:e2e` или точечно `sh scripts/e2e.sh <спек>`
- Дерево чата (git worktree) — по умолчанию для чата с правками: создаётся из основного дерева api — `cd ../perf-review-tool-api && sh scripts/worktree.sh new <чат>`; команды те же, из каталогов дерева (`node_modules` — симлинк на основное дерево); сдача — там же `sync → verify → ff <чат>` (`../docs/DEVELOPMENT.md` §«Параллельные чаты»)

## Обязательно

Стиль работы и все гайды проекта живут уровнем выше — читай перед задачей:
- `../AGENTS.md` — ponytail-режим и карта документов
- `../docs/SESSION-HANDOFF.md` — статус, долги, решения
- `../docs/standards/*.md` — обязательные стандарты кода

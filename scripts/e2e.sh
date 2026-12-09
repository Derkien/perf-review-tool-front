#!/bin/sh
# Изолированный e2e-прогон: эфемерный стек (compose.e2e.yaml, порты 8001/8081),
# демо-сид в его пустую БД, playwright против :8081, снос стека с томами (down -v).
# Live-стенд :8080 не участвует — e2e не оставляет следов в его БД по построению.
# Подъём/снос/пересборка стека — ../perf-review-tool-api/scripts/e2e_stack.sh
# (общая логика с api/scripts/e2e_check.sh).
set -e
cd "$(dirname "$0")/.."

API_DIR=../perf-review-tool-api
STACK=$API_DIR/scripts/e2e_stack.sh

# ensure-images резолвит пути от каталога api (e2e_stack делает cd к себе):
# api-репо — «.», front — сосед (тот же контракт, что у api/scripts/e2e_check.sh)
sh $STACK ensure-images . ../perf-review-tool-front
trap 'sh $STACK down' EXIT INT TERM
sh $STACK up

echo "== демо-сид мира (scripts/seed_demo.py) =="
$API_DIR/.venv/bin/python $API_DIR/scripts/seed_demo.py --base-url http://localhost:8001

echo "== playwright против :8081 =="
E2E_BASE_URL=http://localhost:8081 npx playwright test "$@"

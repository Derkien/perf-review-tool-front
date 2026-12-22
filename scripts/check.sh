#!/bin/sh
# Гейт перед коммитом (openspec: backend-ci-baseline + openapi-contract-codegen):
# codegen-дрейф типов → тайпчек → e2e-спеки загружаются → компонентные тесты.
set -e
cd "$(dirname "$0")/.."

echo "== api:types (дрейф контракта) =="
./scripts/gen-api-types.sh
git diff --exit-code src/api/types.ts \
  || { echo "ДРЕЙФ types.ts — схема новее типов: закоммить обновлённый src/api/types.ts"; exit 1; }

echo "== vue-tsc =="
node_modules/.bin/vue-tsc --noEmit

# типы e2e: каталог вне основного tsconfig (process/fs/path — dev-зависимость @types/node);
# без пакета ступень не пропускается — ошибка типов ловится здесь, а не на живом прогоне
test -d node_modules/@types/node || {
  echo "НЕТ @types/node — поставь в perf-review-tool-front: npm install --save-dev @types/node@24.19.5"; exit 1; }
echo "== e2e: типы =="
node_modules/.bin/tsc -p tsconfig.e2e.json

# спека с синтаксической ошибкой доходила
# до коммита и падала только на живом прогоне. Список тестов загружает каждый файл
echo "== e2e: спеки загружаются =="
node_modules/.bin/playwright test --list > /dev/null

echo "== vitest =="
node_modules/.bin/vitest run

echo "GATE OK"

#!/bin/sh
# Гейт перед коммитом (openspec: backend-ci-baseline + openapi-contract-codegen):
# codegen-дрейф типов → тайпчек → e2e-типы → e2e-спеки загружаются → компонентные тесты.
# Все ступени доходят до конца: один запуск показывает весь список красного, а не первую.
cd "$(dirname "$0")/.." || exit 1

failed=''
step() {  # step <ступень> <проверка…> — провал уходит в итог, гейт не останавливает
  echo "== $1 =="
  name=$1
  shift
  "$@" || failed="$failed $name"
}

types_drift() {  # дрейф — «types.ts ≠ того, что даёт схема», а не «types.ts не закоммичен»:
  # гейт рабочее дерево не переписывает и от git не зависит (как openapi-дрейф в api/scripts/check.sh);
  # временный файл — свой на процесс: гейты двух деревьев (основное и дерево чата) идут одновременно
  out=/tmp/types.gate.$$.ts
  if OPENAPI_TYPES_OUT=$out ./scripts/gen-api-types.sh > /dev/null && cmp -s $out src/api/types.ts; then
    rm -f $out
    return 0
  fi
  rm -f $out
  echo "ДРЕЙФ types.ts — схема новее типов: npm run api:types, закоммитьте src/api/types.ts"
  return 1
}
e2e_types() {  # типы e2e: каталог вне основного tsconfig (process/fs/path — dev-зависимость @types/node);
  # без пакета ступень не пропускается — ошибка типов ловится здесь, а не на живом прогоне
  test -d node_modules/@types/node || {
    echo "НЕТ @types/node — поставь в perf-review-tool-front: npm install --save-dev @types/node@24.19.5"; return 1; }
  node_modules/.bin/tsc -p tsconfig.e2e.json
}
specs_load() {  # спека с синтаксической ошибкой доходила до коммита и падала только на живом прогоне:
  # список тестов загружает каждый файл
  node_modules/.bin/playwright test --list > /dev/null
}

step "api:types (дрейф контракта)" types_drift
step "vue-tsc" node_modules/.bin/vue-tsc --noEmit
step "e2e: типы" e2e_types
step "e2e: спеки загружаются" specs_load
step "vitest" node_modules/.bin/vitest run

if [ -n "$failed" ]; then
  echo "GATE КРАСНЫЙ:$failed"
  exit 1
fi
echo "GATE OK"

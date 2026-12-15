#!/bin/sh
# Изолированный e2e-прогон (openspec: tests-isolation-parallel): E2E_SHARDS эфемерных
# стеков (по умолчанию 4), у каждого своя БД и свой демо-мир (compose.e2e.yaml, порты
# 8001+N / 8081+N). Спеки раскладываются по стекам по кругу по алфавиту; на каждом стеке —
# свой последовательный прогон Playwright (workers: 1 в конфиге): у стека один клиент,
# спеки одного стека видят только друг друга. E2E_SHARDS=1 — прежний режим: один стек :8081.
# Live-стенд :8080 не участвует — e2e не оставляет следов в его БД по построению.
# Подъём/снос/пересборка стека — ../perf-review-tool-api/scripts/e2e_stack.sh
# (общая логика с api/scripts/e2e_check.sh).
# Аргументы: подстроки имён спеков (без «--», например `assignments`) и опции Playwright
# (с «--», например `--headed`); без аргументов — все спеки.
# shortcut: раскладка без весов — самый тяжёлый спек лимитирует ускорение; перейти на
# баланс по времени, когда разброс веток превысит полминуты
set -e
cd "$(dirname "$0")/.."

API_DIR=../perf-review-tool-api
STACK=$API_DIR/scripts/e2e_stack.sh
SHARDS=${E2E_SHARDS:-4}
TMP=$(mktemp -d /tmp/e2e-run.XXXXXX)
NL='
'

# ensure-images резолвит пути от каталога api (e2e_stack делает cd к себе):
# api-репо — «.», front — сосед (тот же контракт, что у api/scripts/e2e_check.sh)
sh $STACK ensure-images . ../perf-review-tool-front
trap 'sh $STACK down all; rm -f $TMP/*; rmdir $TMP' EXIT INT TERM
sh $STACK down all   # сироты убитого прогона: мутированная БД и занятые порты

# аргументы: подстроки имён — в список спеков, опции — построчно (пробелы внутри сохранятся)
SPECS=''; OPTS=''
for arg in "$@"; do
  case $arg in
    --*) OPTS="$OPTS$NL$arg" ;;
    *) found=''
       for f in e2e/*.spec.ts; do case $f in *"$arg"*) found="$found$NL$f" ;; esac; done
       [ -n "$found" ] || { echo "спек по «$arg» не найден в e2e/" >&2; exit 2; }
       SPECS="$SPECS$found" ;;
  esac
done
[ -n "$SPECS" ] || SPECS=$(ls e2e/*.spec.ts)
SPECS=$(printf '%s\n' "$SPECS" | sed '/^$/d' | sort -u)
total=$(printf '%s\n' "$SPECS" | wc -l | tr -d ' ')
N=$SHARDS
[ "$SHARDS" -le "$total" ] || N=$total

bring_up() {  # $1 — номер стека: подъём + демо-сид в его пустую базу
  E2E_SHARD=$1 sh $STACK up \
    && $API_DIR/.venv/bin/python $API_DIR/scripts/seed_demo.py --base-url http://localhost:$((8001 + $1))
}
run_shard() {  # $1 — номер стека: свой последовательный прогон со своим --output
  n=$1
  set --
  # аргументы собираются по строке (спеки стека, затем опции): пробелы внутри не рвутся
  while IFS= read -r spec; do set -- "$@" "$spec"; done <<EOF
$(printf '%s\n' "$SPECS" | awk -v n="$N" -v i="$n" 'NR % n == i % n')
EOF
  while IFS= read -r opt; do [ -n "$opt" ] && set -- "$@" "$opt"; done <<EOF
$OPTS
EOF
  # у каждого стека свой --output; у единственного — прежний test-results/
  [ "$N" -gt 1 ] && set -- "$@" "--output=test-results/shard-$n"
  { E2E_BASE_URL=http://localhost:$((8081 + n)) npx playwright test "$@"
    echo $? > "$TMP/shard-$n.code"
  } 2>&1 | awk -v p="[стек $n] " '{ print p $0; fflush() }'
}

echo "== подъём $N e2e-стек(ов) и демо-сид =="
i=0
while [ "$i" -lt "$N" ]; do bring_up "$i" > "$TMP/up-$i.log" 2>&1 & i=$((i + 1)); done
wait
i=0
while [ "$i" -lt "$N" ]; do
  if ! { curl -fsS "http://localhost:$((8001 + i))/healthz" > /dev/null 2>&1 \
         && grep -q 'SEED OK' "$TMP/up-$i.log"; }; then
    echo "стек #$i не поднялся или не засеян:" >&2; cat "$TMP/up-$i.log" >&2; exit 1
  fi
  echo "стек #$i: $(printf '%s\n' "$SPECS" | awk -v n="$N" -v i="$i" 'NR % n == i % n' | sed 's#e2e/##; s#\.spec\.ts##' | tr '\n' ' ')"
  i=$((i + 1))
done

echo "== playwright: $total спек(ов) на $N стек(ах) =="
started=$(date +%s)
i=0
while [ "$i" -lt "$N" ]; do run_shard "$i" & i=$((i + 1)); done
wait

echo "== итог =="
failed=''
i=0
while [ "$i" -lt "$N" ]; do
  code=$(cat "$TMP/shard-$i.code" 2>/dev/null || echo 1)
  [ "$code" = 0 ] || failed="$failed #$i"
  i=$((i + 1))
done
echo "e2e: стеков $N, спеков $total, время $(( $(date +%s) - started ))с; упавшие стеки:${failed:- нет}"
[ -z "$failed" ]

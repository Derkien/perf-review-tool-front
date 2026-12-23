#!/bin/sh
# Изолированный e2e-прогон (openspec: tests-isolation-parallel): E2E_SHARDS эфемерных
# стеков (по умолчанию 4), у каждого своя БД и свой демо-мир (compose.e2e.yaml, порты
# 8001+N / 8081+N). На каждом стеке — свой последовательный прогон Playwright (workers: 1
# в конфиге): у стека один клиент, спеки одного стека видят только друг друга.
# E2E_SHARDS=1 — прежний режим: один стек :8081.
# Раскладка по стекам — по времени прошлого прогона (кэш node_modules/.cache/e2e-timing.tsv,
# заполняет scripts/e2e-timing.js из JSON-отчётов Playwright): длинные вперёд, каждый — на
# самый свободный стек. Спека без замера получает среднее время; без кэша веса равны — по
# кругу по алфавиту. Внутри стека порядок алфавитный: спек, меняющий мир (zz-…), идёт
# последним. Раскладка печатается в шапке прогона — компания соседей зависит от замеров.
# Live-стенд :8080 не участвует — e2e не оставляет следов в его БД по построению.
# Подъём/снос/пересборка стека и машинный замок прогонов — ../perf-review-tool-api/scripts/e2e_stack.sh
# (общая логика с api/scripts/e2e_check.sh); оттуда же — порты стека: в дереве чата (git worktree)
# свой диапазон, образы, стеки и замок — команды те же, из каталогов дерева (openspec: worktree-parallel).
# Аргументы: подстроки имён спеков (без «--», например `assignments`) и опции Playwright
# (с «--», например `--headed`); без аргументов — все спеки. Опция со значением — одним
# аргументом (`"--grep=шаблон"`): отдельное слово считается именем спеки.
set -e
cd "$(dirname "$0")/.."

API_DIR=../perf-review-tool-api
STACK=$API_DIR/scripts/e2e_stack.sh
SHARDS=${E2E_SHARDS:-4}
TIMING=node_modules/.cache/e2e-timing.tsv
TMP=$(mktemp -d /tmp/e2e-run.XXXXXX)
NL='
'

# машинный замок: второй e2e.sh или e2e_check.sh (соседний чат) ждёт этот прогон, а не убивает
sh $STACK lock "$$" "e2e${*:+: $*}"
# станция — машинный семафор всех деревьев (../perf-review-tool-api/scripts/station.sh): полный прогон
# занимает оба слота, точечный — один; соседи ждут здесь, а не по load и не по договорённости
STATION=$(cd "$API_DIR/scripts" && pwd)/station.sh
sh "$STATION" "$([ $# -gt 0 ] && echo light || echo heavy)" "$$" "e2e${*:+: $*}"
# ensure-images резолвит пути от каталога api (e2e_stack делает cd к себе):
# api-репо — «.», front — сосед (тот же контракт, что у api/scripts/e2e_check.sh)
trap 'sh $STACK unlock "$$"; sh "$STATION" release "$$"; sh $STACK down all; rm -f $TMP/*; rmdir $TMP' EXIT INT TERM
sh $STACK ensure-images . ../perf-review-tool-front
sh $STACK down all   # сироты убитого прогона: мутированная БД и занятые порты

# аргументы: подстроки имён — в список спеков, опции — построчно (пробелы внутри сохранятся)
SPECS=''; OPTS=''
for arg in "$@"; do
  case $arg in
    --*) OPTS="$OPTS$NL$arg" ;;
    *) found=''
       for f in e2e/*.spec.ts; do case $f in *"$arg"*) found="$found$NL$f" ;; esac; done
       [ -n "$found" ] || { echo "спек по «${arg}» не найден в e2e/" >&2; exit 2; }
       SPECS="$SPECS$found" ;;
  esac
done
[ -n "$SPECS" ] || SPECS=$(ls e2e/*.spec.ts)
SPECS=$(printf '%s\n' "$SPECS" | sed '/^$/d' | sort -u)
total=$(printf '%s\n' "$SPECS" | wc -l | tr -d ' ')
N=$SHARDS
[ "$SHARDS" -le "$total" ] || N=$total

# раскладка по стекам: N строк — спеки стека через пробел, внутри стека — по алфавиту
assign() {
  printf '%s\n' "$SPECS" | awk -v N="$N" -v cache="$TIMING" '
    BEGIN {  # веса — время спеков в прошлом прогоне
      while ((getline line < cache) > 0) {
        split(line, a, "\t")
        if (a[2] ~ /^[0-9]+$/ && a[2] > 0) { w[a[1]] = a[2]; sum += a[2]; cnt++ }
      }
    }
    { names[n++] = $0 }
    END {
      avg = cnt ? sum / cnt : 0
      for (i = 0; i < n; i++) { ord[i] = i; wts[i] = (names[i] in w) ? w[names[i]] : avg }
      for (i = 1; i < n; i++) {  # от тяжёлого к лёгкому; при равном весе — по имени
        cur = ord[i]
        for (j = i - 1; j >= 0 && (wts[ord[j]] < wts[cur] || (wts[ord[j]] == wts[cur] && names[ord[j]] > names[cur])); j--)
          ord[j + 1] = ord[j]
        ord[j + 1] = cur
      }
      rot = 0
      for (p = 0; p < n; p++) {  # каждый — на самый свободный стек; при равной загрузке — по кругу
        i = ord[p]; best = rot % N
        for (k = 0; k < N; k++) if (load[k] < load[best]) best = k
        shardOf[names[i]] = best; load[best] += wts[i]; rot = best + 1
      }
      for (k = 0; k < N; k++) {
        line = ""
        for (i = 0; i < n; i++) if (shardOf[names[i]] == k) line = line (line ? " " : "") names[i]
        print line
      }
    }'
}
PLAN=$(assign)

bring_up() {  # $1 — номер стека: подъём + демо-сид в его пустую базу
  E2E_SHARD=$1 sh $STACK up \
    && $API_DIR/.venv/bin/python $API_DIR/scripts/seed_demo.py \
         --base-url "http://localhost:$(E2E_SHARD=$1 sh $STACK port api)"
}
run_shard() {  # $1 — номер стека: свой последовательный прогон со своим --output
  n=$1
  set --
  # аргументы собираются по строке (спеки стека, затем опции): пробелы внутри не рвутся
  while IFS= read -r spec; do [ -n "$spec" ] && set -- "$@" "$spec"; done <<EOF
$(printf '%s\n' "$PLAN" | sed -n "$((n + 1))p" | tr ' ' '\n')
EOF
  # Своё дерево артефактов — вне test-results/: Playwright чистит каталог вывода в начале
  # каждого запуска, и пробник из папки репо с выводом по умолчанию сносил трассы идущего
  # прогона (22.12 — пять падений гонов). --forbid-only: .only — красный, а не прогон одного теста.
  # Список вживую и JSON-отчёт — источник времени спеков для раскладки следующего прогона.
  # Опции запуска идут последними и перекрывают обёрточные (своя --reporter оставит
  # время спеков не обновлённым)
  set -- "$@" "--output=test-results-e2e/stack-$n" --forbid-only
  set -- "$@" --reporter=list,json
  while IFS= read -r opt; do [ -n "$opt" ] && set -- "$@" "$opt"; done <<EOF
$OPTS
EOF
  { E2E_BASE_URL="http://localhost:$(E2E_SHARD=$n sh $STACK port front)" \
      PLAYWRIGHT_JSON_OUTPUT_NAME="$TMP/shard-$n.json" \
      npx playwright test "$@"
    echo $? > "$TMP/shard-$n.code"
  } 2>&1 | awk -v p="[стек $n] " '{ print p $0; fflush() }'
}

echo "== подъём $N e2e-стек(ов) и демо-сид =="
i=0
while [ "$i" -lt "$N" ]; do bring_up "$i" > "$TMP/up-$i.log" 2>&1 & i=$((i + 1)); done
wait
i=0
while [ "$i" -lt "$N" ]; do
  if ! { curl -fsS "http://localhost:$(E2E_SHARD=$i sh $STACK port api)/healthz" > /dev/null 2>&1 \
         && grep -q 'SEED OK' "$TMP/up-$i.log"; }; then
    echo "стек #$i не поднялся или не засеян:" >&2; cat "$TMP/up-$i.log" >&2; exit 1
  fi
  echo "стек #$i: $(printf '%s\n' "$PLAN" | sed -n "$((i + 1))p" | sed 's#e2e/##g; s#\.spec\.ts##g')"
  i=$((i + 1))
done

echo "== playwright: $total спек(ов) на $N стек(ах) =="
started=$(date +%s)
i=0
while [ "$i" -lt "$N" ]; do run_shard "$i" & i=$((i + 1)); done
wait

# время спеков этого прогона — в кэш раскладки следующего
mkdir -p "$(dirname "$TIMING")"
node scripts/e2e-timing.js "$TIMING" "$TMP"/shard-*.json > "$TMP/timing.tsv" \
  || echo "время спеков не сохранено — следующий прогон ляжет по прежнему кэшу" >&2
[ -s "$TMP/timing.tsv" ] && mv "$TMP/timing.tsv" "$TIMING"

echo "== итог =="
failed=''
i=0
while [ "$i" -lt "$N" ]; do
  code=$(cat "$TMP/shard-$i.code" 2>/dev/null || echo 1)
  [ "$code" = 0 ] || failed="$failed #$i"
  i=$((i + 1))
done
# скип в зелёном прогоне — красный (DEVELOPMENT.md: итог читать и по skipped)
node scripts/e2e-skips.js "$TMP"/shard-*.json && skips=нет || skips=есть
echo "e2e: стеков $N, спеков $total, время $(( $(date +%s) - started ))с; упавшие стеки:${failed:- нет}; пропущенные тесты: $skips"
[ -z "$failed" ] && [ "$skips" = нет ]

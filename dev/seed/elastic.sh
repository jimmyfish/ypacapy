#!/usr/bin/env bash
# ypacapy dummy data: Elasticsearch 8+ or OpenSearch 2+
#
#   bash dev/seed/elastic.sh                              # http://localhost:9200, no sign-in
#   bash dev/seed/elastic.sh https://host:9200 -u elastic:secret -k
#
# The first argument is the base URL; the rest go straight to curl. Safe to re-run: it deletes only its own
# indices (capy_*, capy-logs-*, .capy-hidden), the capy-metrics data stream and its template, then writes them again.
#
# No local server?
#   docker run -d --name capy-es -p 127.0.0.1:9200:9200 -e discovery.type=single-node \
#     -e xpack.security.enabled=false -e ES_JAVA_OPTS="-Xms512m -Xmx512m" \
#     docker.elastic.co/elasticsearch/elasticsearch:8.15.1

set -euo pipefail
command -v curl >/dev/null || { echo "curl not found" >&2; exit 1; }
URL="${1:-http://localhost:9200}"
shift || true
ARGS=("$@")

# es METHOD PATH [BODY]: one request; prints the response only when it failed (a 404 on a delete is fine)
es() {
  local method=$1 path=$2 body=${3-} out code
  if [[ -n "$body" ]]; then
    out=$(curl -sS ${ARGS[@]+"${ARGS[@]}"} -X "$method" "$URL/$path" -H 'Content-Type: application/json' --data-binary "$body" -w '\n%{http_code}')
  else
    out=$(curl -sS ${ARGS[@]+"${ARGS[@]}"} -X "$method" "$URL/$path" -w '\n%{http_code}')
  fi
  code=${out##*$'\n'}
  if [[ "$code" -ge 400 && !( "$method" == DELETE && "$code" == 404 ) ]]; then
    echo "$method $path: $code ${out%$'\n'*}" >&2
    exit 1
  fi
}
# bulk FILE: _bulk with NDJSON, refreshed so counts show at once
bulk() {
  local out
  out=$(curl -sS ${ARGS[@]+"${ARGS[@]}"} -X POST "$URL/_bulk?refresh=true" -H 'Content-Type: application/x-ndjson' --data-binary "@$1")
  if grep -q '"errors":true' <<<"$out"; then echo "_bulk had errors: ${out:0:400}" >&2; exit 1; fi
}

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# ── clean up what an earlier run made
es DELETE "_data_stream/capy-metrics"
es DELETE "_index_template/capy-metrics"
# by name: Elasticsearch 8 refuses a wildcard delete (action.destructive_requires_name)
for i in $(curl -sS ${ARGS[@]+"${ARGS[@]}"} "$URL/_cat/indices/capy_*,capy-logs-*,.capy-hidden?h=index&expand_wildcards=all&ignore_unavailable=true&allow_no_indices=true"); do
  es DELETE "$i"
done

# ── capybaras: a mapping with every kind of field the Mapping tab shows (object, nested, multi-field, scaled_float,
#    date with a format, a field that isn't indexed), green (no replicas)
es PUT capy_capybaras '{
  "settings": { "number_of_shards": 1, "number_of_replicas": 0 },
  "mappings": { "properties": {
    "name": { "type": "text", "fields": { "keyword": { "type": "keyword" } } },
    "mood": { "type": "keyword" },
    "weight_kg": { "type": "scaled_float", "scaling_factor": 100 },
    "born_on": { "type": "date", "format": "yyyy-MM-dd" },
    "is_vaccinated": { "type": "boolean" },
    "habitat": { "properties": { "name": { "type": "keyword" }, "pool": { "type": "boolean" } } },
    "friends": { "type": "nested", "properties": { "name": { "type": "keyword" }, "since": { "type": "date" } } },
    "location": { "type": "geo_point" },
    "notes": { "type": "text", "index": false },
    "tags": { "type": "keyword" }
  } }
}'
MOODS=(sleepy calm curious hungry zen)
HABS=(mud-spa reed-bed hot-spring orchard)
: >"$TMP/capy.ndjson"
for i in $(seq 1 60); do
  m=${MOODS[$((i % 5))]}; h=${HABS[$((i % 4))]}
  vac=$([[ $((i % 3)) == 0 ]] && echo false || echo true)
  printf '{"index":{"_index":"capy_capybaras","_id":"%d"}}\n' "$i" >>"$TMP/capy.ndjson"
  printf '{"name":"Capy %d","mood":"%s","weight_kg":%d.%02d,"born_on":"20%02d-%02d-%02d","is_vaccinated":%s,"habitat":{"name":"%s","pool":%s},"friends":[{"name":"Capy %d","since":"2024-0%d-01"}],"location":{"lat":-3.%d,"lon":-60.%d},"notes":"Likes oranges.","tags":["%s","rescued"]}\n' \
    "$i" "$m" $((35 + i % 30)) $((i * 7 % 100)) $((15 + i % 9)) $((1 + i % 12)) $((1 + i % 28)) "$vac" "$h" "$([[ $((i % 2)) == 0 ]] && echo true || echo false)" $((i % 60 + 1)) $((1 + i % 9)) "$i" "$i" "$m" >>"$TMP/capy.ndjson"
done
bulk "$TMP/capy.ndjson"

# ── feedings: 5,000 documents, yellow (one replica nowhere to go on a single node)
es PUT capy_feedings '{ "settings": { "number_of_shards": 2, "number_of_replicas": 1 }, "mappings": { "properties": {
  "capybara_id": { "type": "keyword" }, "food": { "type": "keyword" }, "grams": { "type": "integer" },
  "fed_at": { "type": "date" }, "finished": { "type": "boolean" } } } }'
FOODS=(orange grass melon corn hay)
for part in 0 1; do
  : >"$TMP/feed.ndjson"
  for i in $(seq $((part * 2500 + 1)) $((part * 2500 + 2500))); do
    printf '{"index":{"_index":"capy_feedings"}}\n{"capybara_id":"%d","food":"%s","grams":%d,"fed_at":"2026-%02d-%02dT%02d:%02d:00Z","finished":%s}\n' \
      $((i % 60 + 1)) "${FOODS[$((i % 5))]}" $((50 + i % 400)) $((1 + i % 11)) $((1 + i % 28)) $((i % 24)) $((i % 60)) "$([[ $((i % 7)) == 0 ]] && echo false || echo true)" >>"$TMP/feed.ndjson"
  done
  bulk "$TMP/feed.ndjson"
done

# ── events: 12,000 documents, past the 10,000 from + size limit: page on with a sort (search_after)
es PUT capy_events '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0 }, "mappings": { "properties": {
  "seq": { "type": "long" }, "kind": { "type": "keyword" }, "at": { "type": "date" } } } }'
KINDS=(nap swim eat zoom groom)
for part in $(seq 0 5); do
  : >"$TMP/ev.ndjson"
  for i in $(seq $((part * 2000 + 1)) $((part * 2000 + 2000))); do
    printf '{"index":{"_index":"capy_events","_id":"ev-%05d"}}\n{"seq":%d,"kind":"%s","at":"2026-11-%02dT%02d:%02d:%02dZ"}\n' "$i" "$i" "${KINDS[$((i % 5))]}" $((1 + i % 30)) $((i % 24)) $((i % 60)) $((i % 59)) >>"$TMP/ev.ndjson"
  done
  bulk "$TMP/ev.ndjson"
done

# ── daily indices that fold into one row (capy-logs-2026.12.*), an alias over one index and one over all three
for d in 01 02 03; do
  es PUT "capy-logs-2026.12.$d" '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0 } }'
  : >"$TMP/log.ndjson"
  for i in $(seq 1 $((10#$d * 40))); do
    printf '{"index":{"_index":"capy-logs-2026.12.%s"}}\n{"level":"%s","msg":"capy %d did a thing","at":"2026-12-%sT%02d:00:00Z"}\n' "$d" "$([[ $((i % 9)) == 0 ]] && echo warn || echo info)" "$i" "$d" $((i % 24)) >>"$TMP/log.ndjson"
  done
  bulk "$TMP/log.ndjson"
done
es POST _aliases '{ "actions": [
  { "add": { "index": "capy_capybaras", "alias": "capy_current" } },
  { "add": { "index": "capy-logs-2026.12.*", "alias": "capy_logs" } }
] }'

# ── a data stream (the template makes capy-metrics one) with a few documents
es PUT _index_template/capy-metrics '{ "index_patterns": ["capy-metrics"], "data_stream": {}, "priority": 500,
  "template": { "settings": { "number_of_replicas": 0 } } }'
: >"$TMP/ds.ndjson"
for i in $(seq 1 30); do
  printf '{"create":{"_index":"capy-metrics"}}\n{"@timestamp":"2026-12-01T%02d:00:00Z","pool_temp_c":%d.%d}\n' $((i % 24)) $((24 + i % 6)) $((i % 10)) >>"$TMP/ds.ndjson"
done
bulk "$TMP/ds.ndjson"

# ── an empty index, a closed one, a hidden one (Show hidden), and a scratch index for the write guard
es PUT capy_empty '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0 } }'
es PUT capy_closed '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0 } }'
es POST capy_closed/_close
es PUT .capy-hidden '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0, "index.hidden": true } }'
es PUT capy_scratch '{ "settings": { "number_of_shards": 1, "number_of_replicas": 0 } }'
: >"$TMP/scratch.ndjson"
for i in $(seq 1 200); do
  printf '{"index":{"_index":"capy_scratch","_id":"%d"}}\n{"n":%d,"label":"row %d","created_at":"202%d-06-01"}\n' "$i" "$i" "$i" $((4 + i % 3)) >>"$TMP/scratch.ndjson"
done
bulk "$TMP/scratch.ndjson"

echo "Seeded $URL: capy_capybaras (60), capy_feedings (5,000, yellow), capy_events (12,000), capy-logs-2026.12.01–03, aliases capy_current and capy_logs, data stream capy-metrics, capy_empty, capy_closed, .capy-hidden, capy_scratch (200)."

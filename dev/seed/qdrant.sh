#!/usr/bin/env bash
# ypacapy dummy data: Qdrant 1.10+
#
#   bash dev/seed/qdrant.sh                               # http://localhost:6333, no API key
#   bash dev/seed/qdrant.sh https://host:6333 -H 'api-key: <key>'
#
# The first argument is the base URL; the rest go straight to curl. Safe to re-run: it deletes only its own
# collections (capy_*) and the capy_live alias, then writes them again.
#
# No local server?
#   docker run -d --name capy-qdrant -p 127.0.0.1:6333:6333 qdrant/qdrant

set -euo pipefail
command -v curl >/dev/null || { echo "curl not found" >&2; exit 1; }
command -v python3 >/dev/null || { echo "python3 not found" >&2; exit 1; }
URL="${1:-http://localhost:6333}"
shift || true
ARGS=("$@")

# qd METHOD PATH [BODY]: one request; prints the response only when it failed (a 404 on a delete is fine)
qd() {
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

qd DELETE collections/capy_capybaras
qd DELETE collections/capy_sounds
qd DELETE collections/capy_empty

# capy_capybaras: named vectors (text 8, photo 4, both Cosine) and a sparse one (tags, IDF); ids are UUIDs
qd PUT collections/capy_capybaras '{
  "vectors": { "text": { "size": 8, "distance": "Cosine" }, "photo": { "size": 4, "distance": "Cosine", "on_disk": true } },
  "sparse_vectors": { "tags": { "modifier": "idf" } }
}'
# capy_sounds: one unnamed vector, whole-number ids, 1,500 points so Browse pages on next_page_offset
qd PUT collections/capy_sounds '{ "vectors": { "size": 6, "distance": "Dot" } }'
# capy_empty: no points
qd PUT collections/capy_empty '{ "vectors": { "size": 3, "distance": "Euclid" } }'

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
python3 <<'PY' > "$TMP/capybaras.json"
import json, math, uuid
names = ["Capy 1", "Hana", "Biscuit", "Mochi", "Pebble", "Tofu", "Noodle", "Basil", "Juniper", "Clover", "Pudding", "Maple"]
habitats = ["river", "marsh", "meadow"]
pts = []
for i, n in enumerate(names):
    v = lambda k, d: [round(math.sin(i * 1.7 + j * 0.9 + k), 4) for j in range(d)]
    pts.append({
        "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"capy/{i}")),
        "vector": { "text": v(0.3, 8), "photo": v(1.1, 4), "tags": { "indices": [i % 5, 10 + i % 3, 40 + i], "values": [0.5, 0.25, 0.8] } },
        "payload": { "name": n, "weight_kg": 30 + i * 2.5, "age": 1 + i % 9, "habitat": { "name": habitats[i % 3], "wet": i % 3 != 2 }, "vaccinated": i % 4 != 0, "traits": ["calm", "orange lover"] if i % 2 else ["sleepy"] },
    })
print(json.dumps({ "points": pts }))
PY
qd PUT 'collections/capy_capybaras/points?wait=true' "@$TMP/capybaras.json"
qd PUT 'collections/capy_capybaras/index?wait=true' '{ "field_name": "habitat.name", "field_schema": "keyword" }'
qd PUT 'collections/capy_capybaras/index?wait=true' '{ "field_name": "age", "field_schema": "integer" }'

python3 <<'PY' > "$TMP/sounds.json"
import json, math
kinds = ["whistle", "purr", "click", "bark", "squeal"]
print(json.dumps({ "points": [{ "id": i, "vector": [round(math.cos(i * 0.37 + j), 4) for j in range(6)], "payload": { "kind": kinds[i % 5], "seconds": round(0.2 + (i % 17) / 10, 1), "seq": i } } for i in range(1, 1501)] }))
PY
qd PUT 'collections/capy_sounds/points?wait=true' "@$TMP/sounds.json"

# the alias from a run before goes with its collection; an old one on another collection is dropped here, unchecked
curl -sS ${ARGS[@]+"${ARGS[@]}"} -o /dev/null -X POST "$URL/collections/aliases" -H 'Content-Type: application/json' --data-binary '{ "actions": [{ "delete_alias": { "alias_name": "capy_live" } }] }' || true
qd POST collections/aliases '{ "actions": [{ "create_alias": { "collection_name": "capy_capybaras", "alias_name": "capy_live" } }] }'

echo "Seeded $URL: capy_capybaras (12 points), capy_sounds (1,500), capy_empty, alias capy_live"

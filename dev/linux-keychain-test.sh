#!/usr/bin/env bash
# ypacapy on Linux: the keychain against a real Secret Service, plus the rest of the Rust unit tests
#
#   bash dev/linux-keychain-test.sh
#
# Runs in Docker (image ypacapy-linux-check: Debian bookworm, the Tauri/WebKitGTK build deps, dbus,
# gnome-keyring, libsecret-tools). Builds the image from the Dockerfile below if it's missing. Cargo's
# registry and target dir live in the volumes ypacapy-cargo and ypacapy-target, so only the first run
# compiles everything (10+ min); later runs reuse it. Another run holding the cargo lock just makes this wait.
#
# What it proves:
#   1. With a session bus and an unlocked gnome-keyring (the Secret Service most desktops have):
#      - `cargo test --lib` passes on Linux (the non-ignored tests);
#      - keychain::tests::keychain_roundtrip (#[ignore] because it touches the real keyring) passes:
#        set, get, delete, get-is-none;
#      - the item it writes carries the attributes service=ypacapy_dev and username=test-roundtrip
#        (watched on the bus with dbus-monitor while the test runs), so items are findable the usual way;
#      - afterwards `secret-tool search service ypacapy_dev` finds nothing: the delete really removed it.
#   2. With no session bus at all (a bare TTY, a container, a broken desktop session), the same test
#      fails with an error that says "No keyring found", which is what the app shows the user.
#
# Exits non-zero if any of that doesn't hold.

set -euo pipefail
command -v docker >/dev/null || { echo "docker not found" >&2; exit 1; }
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
IMAGE=ypacapy-linux-check
TEST=keychain::tests::keychain_roundtrip

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "== building image $IMAGE"
  docker build -t "$IMAGE" - <<'EOF'
FROM rust:1-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev \
      build-essential pkg-config clang \
      dbus dbus-x11 gnome-keyring libsecret-tools \
    && rm -rf /var/lib/apt/lists/*
EOF
fi

# drun CMD...: one command in the image, repo mounted at /src, working in src-tauri
drun() {
  docker run --rm \
    -v "$ROOT":/src \
    -v ypacapy-cargo:/usr/local/cargo/registry \
    -v ypacapy-target:/target \
    -e CARGO_TARGET_DIR=/target \
    -w /src/src-tauri \
    "$IMAGE" "$@"
}

# ---------- 1. live Secret Service ----------

echo "== 1. with a session bus and an unlocked gnome-keyring"
drun dbus-run-session -- bash -c '
set -euo pipefail
TEST='"$TEST"'
echo -n pw | gnome-keyring-daemon --unlock --components=secrets >/dev/null

echo "-- cargo test --lib"
cargo test --lib

echo "-- $TEST (ignored test, real keyring), watching the bus"
dbus-monitor --session "type=method_call,interface=org.freedesktop.Secret.Collection,member=CreateItem" >/tmp/bus.log 2>&1 &
mon=$!
sleep 1
cargo test --lib "$TEST" -- --ignored --exact
sleep 1
kill "$mon" 2>/dev/null || true

fail=0
# CreateItem carries the attributes as dict entries: string "key" then string "value"
attrs=$(grep -A1 -E "string \"(service|username)\"$" /tmp/bus.log | grep -oE "string \"[^\"]*\"" | tr "\n" " " || true)
echo "CreateItem attributes seen: ${attrs:-none}"
for want in "string \"service\" string \"ypacapy_dev\"" "string \"username\" string \"test-roundtrip\""; do
  if [[ "$attrs" != *"$want"* ]]; then
    echo "FAIL: expected attribute pair [$want] on the item"; fail=1
  fi
done
if [[ $fail -ne 0 ]]; then echo "--- bus log"; cat /tmp/bus.log; exit 1; fi

echo "-- secret-tool search --all service ypacapy_dev (expect nothing: the test deleted its item)"
left=$(secret-tool search --all service ypacapy_dev 2>&1 || true)
if [[ -n "$left" ]]; then echo "$left"; echo "FAIL: items left behind"; exit 1; fi
echo "ok: nothing left"
'

# ---------- 2. no Secret Service ----------

echo "== 2. no session bus: the roundtrip must fail with \"No keyring found\""
set +e
out=$(drun env -u DBUS_SESSION_BUS_ADDRESS cargo test --lib "$TEST" -- --ignored --exact 2>&1)
code=$?
set -e
echo "$out" | tail -n 25
if [[ $code -eq 0 ]]; then
  echo "FAIL: the test passed without a keyring" >&2; exit 1
fi
if ! grep -q "No keyring found" <<<"$out"; then
  echo "FAIL: it failed (exit $code), but the output has no \"No keyring found\"" >&2; exit 1
fi
echo "ok: failed as expected, with \"No keyring found\""

echo "== all good"

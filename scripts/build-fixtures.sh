#!/usr/bin/env bash
# Rebuild the test-only fixture contracts into contracts/fixtures/wasm.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
cd "$(dirname "$0")/.."
OUT=contracts/fixtures/wasm
TMP=$(mktemp -d)
b(){ stellar contract build --package "$1" ${2:+--features $2} --out-dir "$TMP" >/dev/null 2>&1; mv "$TMP/$(echo $1 | tr - _).wasm" "$OUT/$3.wasm"; }
b fixture-dep "" dep_v1
b fixture-dep v2 dep_v2
b fixture-sacadmin "" sacadmin_v1
b fixture-sacadmin v2 sacadmin_v2
b fixture-manager "" manager
b fixture-relay "" relay
b fixture-setrelay "" setrelay
rm -rf "$TMP"
sha256sum $OUT/*.wasm

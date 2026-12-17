#!/usr/bin/env bash
# Testnet spike: does a contract see another contract's code change on-chain?
set -u
export PATH="$HOME/.cargo/bin:$PATH"
cd "$(dirname "$0")"
N="--network testnet"
S="--source-account spike"
q(){ "$@" 2>&1 | grep -v -E "dotenv|^\s*\+|config.toml|^\s*$|Simulat|Signing|Submit|Transaction hash|ℹ️|🔗|🌎|✅|Installing|Using wasm|Deploying|Saved alias"; }
inv(){ stellar contract invoke $N $S --id "$1" "${@:3}" -- "$2" "${@:999}"; }
say(){ echo; echo "### $*"; }

stellar keys generate spike $N --fund --overwrite >/dev/null 2>&1
ME=$(stellar keys address spike 2>/dev/null); echo "spike account: $ME"

say upload wasm
H1=$(stellar contract upload $N $S --wasm out/target_v1.wasm 2>/dev/null); echo "target_v1 hash $H1"
H2=$(stellar contract upload $N $S --wasm out/target_v2.wasm 2>/dev/null); echo "target_v2 hash $H2"

say deploy
P=$(stellar contract deploy $N $S --wasm out/probe.wasm 2>/dev/null);   echo "probe   $P"
T=$(stellar contract deploy $N $S --wasm-hash $H1 2>/dev/null);         echo "target  $T"
M=$(stellar contract deploy $N $S --wasm out/manager.wasm 2>/dev/null); echo "manager $M"
SAC=$(stellar contract id asset $N --asset native 2>/dev/null);         echo "native SAC $SAC"

call(){ local id=$1; shift; stellar contract invoke $N $S --id $id --send=yes -- "$@" 2>&1 | grep -v -E "dotenv|^\s*\+|config.toml|^\s*$|ℹ️|🌎|Signing|Simulating|Submitting"; }

say "1. lookup on non-Wasm addresses"
echo -n "account:      "; call $P exec --addr $ME
echo -n "native SAC:   "; call $P exec --addr $SAC
echo -n "missing C..:  "; call $P exec --addr CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM

say "2. direct Wasm contract: pin, call, upgrade, call again"
echo -n "exec before:  "; call $P exec --addr $T
echo -n "pin:          "; call $P pin --dep $T
echo -n "guarded:      "; call $P guarded --dep $T
echo -n "upgrade->v2:  "; call $T upgrade --new_wasm_hash $H2; echo
echo -n "version now:  "; call $T version
echo -n "exec after:   "; call $P exec --addr $T
echo    "guarded (expect refusal Error #3):"; call $P guarded --dep $T | head -8

say "3. CAP-0085 fleet member: pin, call, owner re-points tag, call again"
echo -n "publish v1:   "; call $M publish --tag fleet --wasm_hash $H1; echo
F=$(call $M deploy --tag fleet --salt 0000000000000000000000000000000000000000000000000000000000000001 | tr -d '"' | grep -o 'C[A-Z0-9]\{55\}' | head -1); echo "fleet member $F"
echo -n "member ver:   "; call $F version
echo -n "exec member:  "; call $P exec --addr $F
echo -n "pin:          "; call $P pin --dep $F
echo -n "guarded:      "; call $P guarded --dep $F
echo -n "publish v2:   "; call $M publish --tag fleet --wasm_hash $H2; echo
echo -n "member ver:   "; call $F version
echo -n "exec member:  "; call $P exec --addr $F
echo    "guarded (expect refusal Error #3):"; call $P guarded --dep $F | head -8

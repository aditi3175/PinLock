#!/usr/bin/env bash
# Testnet spike part 2: pin a SAC's admin address + the admin's code hash.
set -u
export PATH="$HOME/.cargo/bin:$PATH"
cd "$(dirname "$0")"
N="--network testnet"; S="--source-account spike"
say(){ echo; echo "### $*"; }
call(){ local id=$1; shift; stellar contract invoke $N $S --id $id --send=yes -- "$@" 2>&1 | grep -v -E "dotenv|^\s*\+|config.toml|^\s*$|ℹ️|🌎|Signing|Simulating|Submitting|✅" | head -4; }

ME=$(stellar keys address spike 2>/dev/null); echo "issuer/spike $ME"
say upload + deploy
HA1=$(stellar contract upload $N $S --wasm out/sacadmin_v1.wasm 2>/dev/null); echo "sacadmin v1 $HA1"
HA2=$(stellar contract upload $N $S --wasm out/sacadmin_v2.wasm 2>/dev/null); echo "sacadmin v2 $HA2"
P=$(stellar contract deploy $N $S --wasm out/probe.wasm 2>/dev/null);  echo "probe2  $P"
A=$(stellar contract deploy $N $S --wasm-hash $HA1 2>/dev/null);       echo "admin A $A"
B=$(stellar contract deploy $N $S --wasm-hash $HA1 2>/dev/null);       echo "admin B $B"
SAC=$(stellar contract asset deploy $N $S --asset SPK:$ME 2>/dev/null); echo "SAC SPK $SAC"

say "1. admin is the issuer account"
echo "admin_now:"; call $P admin_now --token $SAC
echo "pin_token:"; call $P pin_token --token $SAC
echo "guarded_token:"; call $P guarded_token --token $SAC

say "2. issuer hands admin to contract A  (expect refusal #4 AdminChanged)"
echo "set_admin->A:"; call $SAC set_admin --new_admin $A
echo "guarded_token:"; call $P guarded_token --token $SAC

say "3. re-pin with A as admin"
echo "pin_token:"; call $P pin_token --token $SAC
echo "guarded_token:"; call $P guarded_token --token $SAC

say "4. A upgrades its own code to v2  (expect refusal #5 AdminCodeChanged)"
echo "A.upgrade:"; call $A upgrade --new_wasm_hash $HA2
echo "A.version:"; call $A version
echo "admin_now:"; call $P admin_now --token $SAC
echo "guarded_token:"; call $P guarded_token --token $SAC

say "5. re-pin, then A hands admin to contract B  (expect refusal #4)"
echo "pin_token:"; call $P pin_token --token $SAC
echo "guarded_token:"; call $P guarded_token --token $SAC
echo "A.hand_over->B:"; call $A hand_over --sac $SAC --new_admin $B
echo "admin_now:"; call $P admin_now --token $SAC
echo "guarded_token:"; call $P guarded_token --token $SAC

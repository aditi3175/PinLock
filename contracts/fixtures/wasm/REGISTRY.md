# `registry_v0_9_0.wasm`

The Stellar Registry contract, used as a local test fixture for `pin_named` / `repin_named`.

- **What it is:** the exact Wasm the live testnet root registry `CAAXJETKPYAATU4HVVQUTE2FFBULNFGZNEOC3MS635U5K3GZLAY2HI4M` runs, read from the ledger on 2026-12-20 (`getContractWasmByContractId`). SHA-256 `f9be3fac69ce0ef55331c111c213ff7178ed98e3f57dc88e81b188376553cb75`, the same hash the mainnet root registry runs.
- **Source:** [stellar-registry/contracts](https://github.com/stellar-registry/contracts), `contracts/registry`, release v0.9.0 (commit `09dafe8`). Its `src/` is unchanged from there to `48e8261` (2026-12-17).
- **License:** Apache-2.0 (see the LICENSE file in that repository), © its authors. Unmodified.
- **Behaviour Pinlock relies on** (all in that source):
  - `fetch_hash(wasm_name, version)` returns the hash published for that name and version, or a contract error (`NoSuchWasmPublished`, `NoSuchVersion`): `src/registry/wasm.rs`, `Publishable::fetch_hash` and `PublishedWasm::get_hash`.
  - `manager()` returns the registry's manager. A registry with a manager is *managed*: the first publish of any name needs the manager's approval (`src/registry/wasm.rs`, `authorize`); later versions need the name's author. The root registry must have one (`src/lib.rs`, `__constructor`, `ManagerRequired`). The `unverified` registry, which the root deploys in its constructor, has none, so anyone can claim a new name there.
  - Versions must increase (`validate_version`), and a hash can be published only once per registry (`HashAlreadyPublished`).
  - The registry is upgradable by its admin (`upgrade`), which is why `pin_named` pins the registry contract too.

Pinlock is not affiliated with, used by or endorsed by the Stellar Registry project.

<!-- Generated from packages/engine/src/rules. Run `pnpm docs:rules` after changing a rule. -->

# DOME-STL-004: Look-alike of a Stellar SDK package

| Category | Default level |
|---|---|
| `stellar` | 🟠 review |

Dependencies in `package.json` or `Cargo.toml` that imitate `@stellar/stellar-sdk`, `@stellar/freighter-api` or `soroban-sdk`, or that fetch those names from somewhere else.

## Why it matters

A dependency runs code on install (npm lifecycle scripts) or on build (a crate's `build.rs` and procedural macros), and Stellar projects hold signing keys. A one-letter slip such as `stellar-skd`, a dropped scope such as `freighter-api`, or a borrowed name that resolves somewhere else is enough to run a stranger's code with access to them. The `@stellar` npm scope belongs to the Stellar Development Foundation, so look-alikes inside it cannot be squatted and are not reported; neither are the deprecated official names (`stellar-sdk`, `stellar-base`, `soroban-client`, `js-xdr`) or the official `soroban-*` crates. `soroban-sdk` was never an npm package of the SDF and its npm name is unpublished, so anyone can claim it. Confirmed malicious names belong in `packages/intel`, where DOME-IOC-003 blocks them.

## What Dome reports

- package.json depends on a package whose name imitates an official Stellar package.
- package.json depends on `soroban-sdk`, a Rust crate name that is not an official npm package.
- package.json installs a different package under the name of an official Stellar package (an `npm:` alias).
- package.json fetches an official Stellar package name from a git, URL or file source outside github.com/stellar.
- Cargo.toml depends on a crate whose name imitates soroban-sdk.
- Cargo.toml fetches soroban-sdk from a git repository outside github.com/stellar.

Reasons are fixed text. A finding never quotes the scanned repository.

## False positives

An unrelated package that happens to sit one or two edits from a protected name, or a deliberate fork pinned to your own repository. Check who publishes it; accept it with a hash-pinned `allow` entry.

Accept a reviewed finding with a hash-pinned entry in `.dome.yml` (`dome scan . --explain` prints one). Editing the file invalidates the exception.

## References

- [npm: About scopes](https://docs.npmjs.com/about-scopes)
- [Cargo: Specifying dependencies (renaming, git sources)](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html)
- [npm Unpublish Policy](https://docs.npmjs.com/policies/unpublish)

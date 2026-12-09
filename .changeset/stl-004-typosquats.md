---
'@dome-security/engine': minor
---

New rule DOME-STL-004 reviews dependencies in `package.json` and `Cargo.toml` that imitate `@stellar/stellar-sdk`, `@stellar/freighter-api` or `soroban-sdk` (misspellings, dropped or swapped scopes, decorative affixes, renamed crates), `soroban-sdk` used as an npm name, and official names aliased to another package or fetched from a source outside github.com/stellar.

# stellar-lookalike-dependencies

A Soroban dapp whose manifests pull in look-alikes of the Stellar SDKs: a
misspelt crate behind a rename in `Cargo.toml`, and in `web/package.json` a
dropped `@stellar` scope plus the real SDK name aliased to another package.
The manifests are never installed or built; no package here exists for them
to fetch on purpose.

Expected: DOME-STL-004 (review).

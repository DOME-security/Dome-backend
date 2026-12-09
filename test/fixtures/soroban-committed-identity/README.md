# soroban-committed-identity

An ordinary Soroban contract project whose author ran the Stellar CLI with a
project-local config folder and committed it. `test/scenarios.test.ts` writes
`.stellar/identity/deployer.toml` at run time with a seed phrase made of words
outside the BIP-39 list, so no usable secret is ever committed.

Expected: DOME-STL-003 reports the identity file (review).

---
'@dome-security/engine': minor
---

DOME-STL-003 now also reports committed Stellar CLI identity files (`.stellar/identity/*.toml`, `.soroban/identity/*.toml`) and `seed_phrase` fields in TOML files. Seed phrases have no `S…` form, so they were missed before.

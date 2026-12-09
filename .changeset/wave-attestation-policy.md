---
'@dome-security/server': minor
---

On-chain attestation now follows `ATTESTATION_POLICY`. The default, `wave`, attests default-branch scans of public repositories on the Stellar Wave list (`packages/server/data/wave-repos.txt`, replaceable with `WAVE_REPOS_FILE` and extendable with `WAVE_REPOS`). `all` keeps the previous behaviour and `off` publishes nothing. Scans the policy leaves out are taken out of the queue rather than marked failed.

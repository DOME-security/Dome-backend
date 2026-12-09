---
'@dome-security/engine': patch
---

DOME-ENV-001 and the Stellar rules that look for network use no longer count `fetch` when it only appears in a type (`typeof fetch`) or an optional member declaration (`fetch?:`). This false positive made Dome block its own repository.

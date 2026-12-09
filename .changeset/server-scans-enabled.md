---
'@dome-security/server': minor
---

`SCANS_ENABLED=false` makes `POST /v1/scans` answer 503 on deployments that run no scan workers, instead of queueing scans that never run.

---
'@dome-security/server': minor
---

Cap webhook and API payload processing costs with per-route body limits (25 MiB for GitHub webhooks, 4 KiB for `POST /v1/scans`, 64 KiB default), pre-parse signature header and raw-body HMAC checks, linear-time JSON nesting depth enforcement, and rejected-payload metrics (`app.payloadMetrics`).

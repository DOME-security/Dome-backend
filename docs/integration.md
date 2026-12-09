# Integration with dome-frontend and dome-contracts

The interfaces this repository shares with the other two Dome repositories. For the overview diagram, see [ARCHITECTURE.md](../ARCHITECTURE.md).

dome-backend is one of three repositories in the Dome Security org. It owns detection and serving; the other two own the interface and the chain.

| Repository | Role | Direction |
|---|---|---|
| [`dome-frontend`](https://github.com/DOME-security/Dome-frontend) | The web app | Calls this repo's REST API |
| [`dome-contracts`](https://github.com/DOME-security/Dome-contracts) | The on-chain Dome Registry (Soroban) | Emits events this repo reads; accepts attestations this repo publishes |

**dome-frontend**

- *Receives from it:* HTTP requests to the API in `packages/server`: `POST /v1/scans` to start a scan, `GET /v1/scans/:id` to poll it, `GET /v1/repos/:owner/:repo` for a repo's latest verdict, and `GET /v1/indicators` and `GET /v1/indicators/:sha256` for registry indicators. Browser origins must be listed in `CORS_ORIGINS`.
- *Sends to it:* JSON scan results (verdict, findings, report hash) and indicator pages. Reasons in a result never quote text chosen by the scanned repo, so the frontend can render them without extra escaping logic for attacker-controlled prose.
- *Shared interface:* [`openapi.json`](../openapi.json), generated from the route schemas (`pnpm openapi`; a test fails when it is stale), for a typed client, and [`packages/engine/rules.json`](../packages/engine/rules.json), the rule catalogue (`id`, `level`, `title`, `description`, `docsUrl`) the frontend maps rule IDs to fixed text with. The prose is in [`docs/api.md`](api.md). A change to a response shape is a breaking change for the frontend.

**dome-contracts**

- *Receives from it:* contract events, read through Stellar RPC by `packages/indexer` and decoded by `packages/registry-client`: `attest` and `retract_attest` (repo, commit, verdict, rules hash, report hash, attester), and `propose`, `approve` and `retract` (an indicator with its campaign and evidence). They are stored in PostgreSQL as an index; the chain stays the source of truth.
- *Sends to it:* `attest(attester, { repo, commit, verdict, scanner, rules, report })` invocations from the server, where `report` is the SHA-256 of the canonical JSON report and `rules` the hash of the rule set that produced it, so anyone can check a published verdict against a report. Workers never hold the signing key.
- *Shared interface:* the TypeScript bindings generated in `dome-contracts`, vendored unmodified in [`packages/registry-client/vendor`](../packages/registry-client/vendor/README.md) with their commit and file hashes until the package is published. [`packages/registry-client`](../packages/registry-client/src/schema.ts) wraps them and is the only place to adapt when the contract changes.

**Inside this repo**, approved registry indicators flow into the same `packages/intel` format the engine reads (`hash`, `marker`, `package`, `domain`). `dome intel update` fetches them from the API server (`--api` or `DOME_API_URL`), which serves what the indexer has read from the chain, so a registry approval changes detection without a release.

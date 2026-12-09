# Architecture

Dome is three repositories that meet at the **Dome Registry**, a Soroban
contract on Stellar:

| Repository | What it is |
|---|---|
| [Dome-contracts](https://github.com/DOME-security/Dome-contracts) | The Dome Registry contract (Rust, Soroban) and its generated TypeScript bindings |
| **Dome-backend** (this repo) | The detection engine, CLI, GitHub Action, API, scan workers and the registry indexer |
| [Dome-frontend](https://github.com/DOME-security/Dome-frontend) | The web app: check a repository or a file, explore the registry, curate indicators with Freighter |

The registry holds two things, both publicly verifiable on the ledger:

- **Indicators**: SHA-256 hashes of known-malicious files (a VS Code task, a
  fake font, a loader script). A hash becomes active only when M of N
  curators approve it.
- **Attestations**: a scan result for one commit of one public repository
  (verdict, scanner version, rule-set hash, report hash), signed by an
  authorised attester.

## How the pieces connect

```mermaid
flowchart LR
    subgraph dev["Developer machine / CI"]
        CLI["dome CLI<br/>npx @dome-security/cli"]
        ACT["GitHub Action<br/>packages/action"]
    end

    subgraph backend["Dome-backend"]
        ENG["engine<br/>rules, never executes code"]
        INTEL["intel<br/>bundled indicators"]
        API["API server<br/>Fastify, /v1/*"]
        DB[("PostgreSQL")]
        W["scan workers<br/>sandboxed"]
        PX["egress proxy<br/>github.com only"]
        IDX["indexer"]
    end

    subgraph chain["Stellar (testnet)"]
        REG{{"Dome Registry<br/>Soroban contract"}}
        RPC["Stellar RPC"]
    end

    subgraph contracts["Dome-contracts"]
        SRC["registry contract<br/>contracts/registry"]
        BIND["@dome-security/<br/>registry-bindings"]
    end

    subgraph frontend["Dome-frontend"]
        WEB["web app"]
        FR["Freighter wallet"]
    end

    GH[("GitHub")]

    CLI --> ENG
    ACT --> ENG
    ENG --- INTEL
    CLI -. "dome intel update" .-> API

    WEB -- "REST: scans, repos, indicators" --> API
    API --> DB
    W --> DB
    W -- "clone over HTTPS" --> PX --> GH
    W --> ENG
    API -- "attest() with the attester key" --> RPC
    IDX -- "contract events" --> RPC
    IDX --> DB
    RPC --- REG

    WEB -- "latest(), is_known_bad()<br/>ledger spot-checks" --> RPC
    WEB --> FR
    FR -- "propose / approve / retract<br/>(curators sign)" --> RPC

    SRC -- "deployed to" --> REG
    SRC -- "make bindings" --> BIND
    BIND -.-> API
    BIND -.-> IDX
    BIND -.-> WEB
```

Solid arrows are runtime calls; dotted arrows are build-time dependencies.

### What each repository gives the others

| Artifact | From | To | How it is pinned |
|---|---|---|---|
| Contract id on testnet | Dome-contracts [`docs/deployments.md`](https://github.com/DOME-security/Dome-contracts/blob/main/docs/deployments.md) | backend (`REGISTRY_CONTRACT_ID`, `fly.toml`), frontend config | One row per deployment; the source of truth |
| `@dome-security/registry-bindings` | Dome-contracts `bindings/ts` | backend `packages/registry-client`, frontend `src/lib/stellar` | Vendored today (`packages/registry-client/vendor`); an exact npm version once published |
| `openapi.json` | backend (generated from the route schemas) | frontend `src/vendor/openapi.json` → typed client | Attached to each [GitHub release](https://github.com/DOME-security/Dome-backend/releases) |
| `rules.json` | backend engine (rule IDs, reasons, docs) | frontend, to word findings itself | Attached to each GitHub release |
| GitHub Action | backend `packages/action` | any repository's workflow | Pinned by commit SHA of the `action-vX.Y.Z` tag |

## Inside this repository

| Package | Role | Runs where |
|---|---|---|
| `packages/engine` | Detection rules (`DOME-*`), parsers, grading, report formats (text, JSON, SARIF, Markdown). Reads files as text and bytes; never executes, evaluates or `require`s them, and parses in linear time. | Everywhere below |
| `packages/intel` | Indicator data bundled with each release: known-bad file hashes, markers, packages and domains | With the engine |
| `packages/cli` | `dome scan`, `sweep`, `sweep-remote`, `intel`, `init` | Developer machines, CI |
| `packages/action` | GitHub Action: diff scans on pull requests, SARIF, PR comment | GitHub Actions runners |
| `packages/server` | Fastify API (`/v1/scans`, `/v1/repos`, `/v1/indicators`, GitHub webhooks), and the attestation publisher, which holds the attester key | Hosted |
| `packages/worker` | Claims queued scans, reads the repository as git objects, runs the engine | Hosted, in the sandbox |
| `packages/indexer` | Follows registry events through Stellar RPC and mirrors indicators and attestations into PostgreSQL | Hosted |
| `packages/registry-client` | Typed wrapper over the bindings: decode events, read attestations, `attest()` | Server, indexer |

## Scanning paths

1. **Locally and in CI (the main path).** The CLI and the Action run the
   engine with bundled indicators, offline. Nothing is uploaded. The CLI can
   refresh indicators from the API (`dome intel update`).
2. **Through the API.** `POST /v1/scans` queues a scan of a public
   repository; a worker scans it in the sandbox; default-branch results of
   Stellar Wave repositories are attested on chain (see
   [docs/attestation.md](docs/attestation.md)). The hosted testnet API runs no
   workers yet (see "Known limitations" in the README).

## Trust boundaries

- **Scanned repositories are hostile.** The engine never executes them.
  Workers still run as if that guarantee could fail: no credentials, a
  read-only root, dropped capabilities, bounded resources, and a network whose
  only exit is a proxy to `github.com` ([docs/deployment.md](docs/deployment.md#the-worker-sandbox)).
- **Only the API server holds a key**, the testnet attester key, and only if
  configured. Workers and the indexer hold none.
- **Verdict text is fixed.** Findings carry rule IDs and reason keys; no text
  chosen by a scanned repository is ever quoted in a verdict, here or in the
  frontend.
- **The chain is the source of truth for the registry.** The indexer can
  rebuild its tables from events, and the frontend re-checks API answers
  against the ledger.

## Status

Testnet beta. The registry contract has not been independently reviewed and
is deployed to testnet only. See the README for known limitations.

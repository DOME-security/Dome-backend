# Dome

**Verifiable security signals for the Stellar ecosystem.**

[![ci](https://github.com/DOME-security/Dome-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/DOME-security/Dome-backend/actions/workflows/ci.yml)
[![self-scan](https://github.com/DOME-security/Dome-backend/actions/workflows/dome.yml/badge.svg)](https://github.com/DOME-security/Dome-backend/actions/workflows/dome.yml)
[![CodeQL](https://github.com/DOME-security/Dome-backend/actions/workflows/codeql.yml/badge.svg)](https://github.com/DOME-security/Dome-backend/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/DOME-security/Dome-backend/badge)](https://securityscorecards.dev/viewer/?uri=github.com/DOME-security/Dome-backend)
![status: testnet beta](https://img.shields.io/badge/status-testnet%20beta-orange)
![Stellar: testnet](https://img.shields.io/badge/Stellar-testnet-blue)
[![license](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)

Dome checks a repository for code it would run without asking — a VS Code
task that fires when the folder opens, an install hook, a "font" that is
really JavaScript — and for what Stellar developers in particular stand to
lose: CLI identities, Freighter, xBull and Albedo vaults, committed secret
keys and look-alike SDK packages. It reads files as text and bytes and
**never executes them**.

By default, Dome's API attests scan results for public repositories in the
[Stellar Wave Program](https://www.drips.network/wave) **on Stellar**, in the
Dome Registry, a Soroban contract ([how](docs/attestation.md)), so
anyone can check a verdict for a commit against the ledger instead of
trusting Dome's API. The registry also holds hashes of known-malicious
files, approved M-of-N by curators.

Why Stellar first: in October 2026 a campaign planted a folder-open VS Code
task, a hidden install hook and a font file that was really obfuscated
JavaScript in several Stellar Wave repositories, as reported in
[Stellar-Light/stellarlight#1833](https://github.com/Stellar-Light/stellarlight/pull/1833).

This repository is the scanner and API. It works with
[Dome-contracts](https://github.com/DOME-security/Dome-contracts) (the registry) and
[Dome-frontend](https://github.com/DOME-security/Dome-frontend) (the web app);
see [ARCHITECTURE.md](ARCHITECTURE.md).

## Status: testnet beta

Usable today from the CLI and the GitHub Action. Everything on chain is on
**Stellar testnet**. Known limitations:

- **The registry contract has not been independently reviewed** and is deployed to testnet only. Testnet is reset from time to time, which wipes it until it is redeployed.
- **The hosted API runs no scan workers.** Fly.io cannot limit their network to GitHub the way the [worker sandbox](docs/deployment.md#the-worker-sandbox) requires, so `POST /v1/scans` answers `503` there, and the web app's "check a repo" page cannot use it yet. Scan with the CLI or the Action.
- **The hosted API publishes no attestations yet.** No attester key is configured; it serves what the indexer reads from the registry.
- **The registry bindings are vendored** for contract 0.1.0. Contract 0.2.0 is not deployed yet.
- **The GitHub App (M6) is only a webhook intake.** No install flow, no private repositories, no results posted back to GitHub. See the [roadmap](docs/roadmap.md).
- **Detection is pattern-based.** It finds known techniques and known-bad files, can be evaded by new ones, and has false positives. *No known pattern found is not the same as safe.*

## Live API

**https://dome-api-testnet.fly.dev** · `GET /healthz` · [API reference](docs/api.md) · [`openapi.json`](openapi.json)

```bash
curl https://dome-api-testnet.fly.dev/healthz
curl https://dome-api-testnet.fly.dev/v1/indicators
```

Reads the Dome Registry on testnet ([contract id](https://github.com/DOME-security/Dome-contracts/blob/main/docs/deployments.md)).
Deployment: [docs/deployment.md](docs/deployment.md#flyio-hosted-testnet-api).

## Quick start

Node 22 or later. Nothing is uploaded; scans run on your machine.

```bash
# 1. Scan a folder before you open it in an editor or run npm install
npx @dome-security/cli scan .

# 2. Scan a public repository (a temporary clone, read as git objects, then deleted)
npx @dome-security/cli scan https://github.com/owner/repo

# 3. Review only what a contributor's pull request changes
git fetch origin pull/123/head:pr-123 && npx @dome-security/cli scan . --diff main...pr-123

# 4. Read offline documentation for a rule or list bundled rules in the terminal
npx @dome-security/cli explain DOME-VSC-001
npx @dome-security/cli rules list --category stellar
```

Exit codes: `0` nothing found, `1` review, `2` block, `3` could not check.
Add `--format sarif` or `--format json` for tools.

**In CI:** the [GitHub Action](packages/action/README.md) scans every pull
request with a read-only token. Pin it by the commit SHA from the
[latest release](https://github.com/DOME-security/Dome-backend/releases).

## Stellar rules

| Rule | Finds |
|---|---|
| [DOME-STL-001](docs/rules/DOME-STL-001.md) | Code that reads Stellar CLI identities (`~/.config/stellar/identity`) or runs `stellar keys secret` to print them; blocks with network use or in an install hook |
| [DOME-STL-002](docs/rules/DOME-STL-002.md) | Code that reads browser wallet storage; names Freighter, xBull and Albedo vaults and blocks when it reaches for them on disk |
| [DOME-STL-003](docs/rules/DOME-STL-003.md) | Committed secret keys (`S…` with a valid checksum), committed CLI identity files and seed phrases |
| [DOME-STL-004](docs/rules/DOME-STL-004.md) | Look-alikes of `@stellar/stellar-sdk`, `@stellar/freighter-api` and `soroban-sdk`, and official names pulled from elsewhere |

These sit beside the general rules for auto-run files and payloads. All rules: [docs/rules](docs/rules/README.md).

## Documentation

| | |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the contracts, this backend and the web app connect |
| [How Dome works](docs/how-dome-works.md) | What it detects, how findings are graded, `.dome.yml`, design principles |
| [On-chain attestation](docs/attestation.md) | Which scans are attested, the flow, and how to verify one yourself |
| [Rules](docs/rules/README.md) · [Writing a rule](docs/writing-a-rule.md) | One page per rule; how to add one |
| [API](docs/api.md) · [Deployment](docs/deployment.md) | REST API; running the service and the worker sandbox |
| [Integration](docs/integration.md) | The interfaces shared with Dome-frontend and Dome-contracts |
| [Incident response](docs/incident-response.md) | What to do after a finding |
| [Roadmap](docs/roadmap.md) | Milestones and what is planned |

## Contributing

Contributions come through the **Stellar Wave Program** on Drips:

1. Pick an [open issue labelled `Stellar Wave`](https://github.com/DOME-security/Dome-backend/issues?q=is%3Aissue+is%3Aopen+label%3A%22Stellar+Wave%22) (new here? try [`good first issue`](https://github.com/DOME-security/Dome-backend/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)).
2. Apply in the [Drips Wave app](https://www.drips.network/wave) and wait to be assigned.
3. Set up and open a pull request as described in [CONTRIBUTING.md](CONTRIBUTING.md):

```bash
pnpm install --ignore-scripts && pnpm test   # or: docker compose up
```

Every pull request needs tests with inert fixtures; rule changes need a
false-positive corpus run. See the [Code of Conduct](CODE_OF_CONDUCT.md) and
the [Drips Wave Terms and Rules](https://docs.drips.network/wave/terms-and-rules).

## Security

Report vulnerabilities and scanner bypasses privately through **Report a
vulnerability** on this repository ([SECURITY.md](SECURITY.md)). Never submit
real malware, working payloads or live attacker URLs; fixtures are inert
look-alikes.

## License and acknowledgments

Apache-2.0 ([LICENSE](LICENSE)). Built on public incident research:
OpenSourceMalware's [PolinRider dossier](https://github.com/OpenSourceMalware/PolinRider),
Microsoft's [report on malicious Next.js repositories](https://www.microsoft.com/en-us/security/blog/2026/02/24/c2-developer-targeting-campaign/),
Abstract Security's [VS Code tasks analysis](https://www.abstract.security/blog/contagious-interview-tracking-the-vs-code-tasks-infection-vector),
the [RMG-Py incident report](https://github.com/ReactionMechanismGenerator/RMG-Py/issues/3008),
Socket's [GhostAction write-up](https://socket.dev/blog/ghostaction-cloud-credentials)
and the [Stellar Light repo-security holds](https://github.com/Stellar-Light/stellarlight/pull/1833).

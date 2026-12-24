# How Dome works

This page holds the detail that used to live in the README.

## What it detects

- **Auto-run surface detection:** flags `.vscode/tasks.json` tasks with `runOn: folderOpen`, `task.allowAutomaticTasks: on`, `.vscode` hidden by `files.exclude`, npm `preinstall`/`postinstall`/`prepare` scripts, dev container commands, AI agent hooks (`.claude/`, `.cursor/`, `.mcp.json`), new or changed GitHub workflows, `.gitignore` changes and committed git hooks (`DOME-VSC-*`, `DOME-NPM-*`, `DOME-DEV-*`, `DOME-AGT-*`, `DOME-GHA-*`, `DOME-GIT-*`).
- **Payload detection:** fake fonts checked by format header fields rather than magic bytes, assets referenced from execution positions, code appended after the module body in JS/TS config files, heavy whitespace padding, runtime code construction (`eval`, `new Function`, `vm.runIn*`), `.env` exfiltration and clock-rewinding force-push propagation scripts (`DOME-AST-*`, `DOME-CFG-*`, `DOME-ENV-*`, `DOME-PRP-*`).
- **Known indicators and Stellar-specific rules:** known-bad file hashes, published campaign markers, malicious npm packages and C2 domains, kept in `packages/intel` data files so they update without a release (`DOME-IOC-*`); plus code that reads Stellar CLI identities or browser wallet storage, and committed Stellar secret keys (`DOME-STL-*`).
- **Graded verdicts, not alarm floods:** 🔴 **block** for payloads and indicator matches (fails the check), 🟠 **review** when an auto-run surface is added or changed, ⚪ **info** for context. Combinations escalate: `DOME-VSC-001` alone is review; with `DOME-AST-001` in the same change it is block. Reasons never quote text chosen by the scanned repo.
- **Three ways to scan:** the `dome` CLI (`dome scan`, `dome explain`, `dome rules list`, `dome sweep`, `dome sweep-remote`, `dome intel update`, `dome init`) with text, JSON, SARIF and Markdown output; a fork-safe GitHub Action (`pull_request` only, `contents: read`, `report` or `enforce` mode); and a REST API and a GitHub App webhook endpoint that power `dome-frontend`. Org-wide install, private repositories and scheduled sweeps are planned (see [Roadmap](roadmap.md)).
- **Per-repo configuration:** an optional `.dome.yml` marks fixtures, accepts a reviewed task by content hash and raises severities. It can never lower a block caused by a known indicator.

## How findings are graded

Every finding has a level: 🔴 **block**, 🟠 **review** or ⚪ **info**. A scan's verdict is the highest level found, except that a file Dome could not check makes the verdict **incomplete** ("could not check") unless something already blocks. A scan is never clean when a relevant file was too large, unreadable, unparseable or a symlink.

- A rule's default level is listed in [`docs/rules/`](rules/README.md); some reasons set their own (a task that runs a font with `node` always blocks).
- **Combinations escalate.** In a diff scan, a payload finding (`DOME-AST-001`, `DOME-CFG-001`, `DOME-CFG-003`, `DOME-ENV-001`) plus any auto-run surface in the same change becomes one block. In a full scan, a folder-open task (`DOME-VSC-001`) plus a fake font (`DOME-AST-001`) anywhere in the tree blocks. A folder-open task, automatic tasks turned on and a hidden `.vscode` together block. A folder-open task alone is review.
- **Configuration.** `.dome.yml` can mark fixture paths, accept a reviewed finding by content hash, and change levels. Known-indicator findings (`DOME-IOC-*`) can never be lowered. A repository's own `.dome.yml` is *untrusted* by default: it can raise levels but its fixtures, allow entries and lowered levels are ignored. It is trusted only where it comes from a branch the maintainers control (the Action, which reads it from the base commit of a pull request, and `dome scan --trust-config`).
- **Fixed wording.** Every reason is text written in the rule, keyed by rule ID. Nothing the scanned repository wrote reaches a verdict; file paths are the only repository-chosen text in a report, and control, zero-width and bidi characters are stripped from them.

## Design principles

Dome reads untrusted repositories, so the engine is built to never become the attack path. Never execute: JSON with comments is parsed, not evaluated, and JS is tokenized, not run. Parsing is linear-time with no backtracking regular expressions on untrusted input, and a failed read is never "clean". Verdicts never repeat the repo's words, so a malicious repo cannot write "safe to install" into a warning a person or an AI agent will relay. Scans are deterministic and offline by default, and every report ends with: *"No known pattern found is not the same as safe."*

## Repository layout

```
packages/
├── engine/           File walker, git object reader, parsers, rules, grading (no network, no exec)
│   ├── parsers/      jsonc, package.json, devcontainer, workflow YAML, JS tokenizer, font headers
│   ├── rules/        One file per rule, each with fixtures and tests
│   └── report/       text, json, sarif, markdown reporters
├── intel/            Versioned indicator data (hashes, packages, domains, markers) + loader
├── cli/              `dome scan`, `dome explain`, `dome rules`, `dome sweep`, `dome sweep-remote`, `dome intel`, `dome init`
├── action/           The GitHub Action (bundled; used as dome-security/dome-backend/packages/action@<sha>)
├── server/           Fastify REST API + GitHub App webhooks
├── worker/           Scan workers pulling jobs from a queue; run in the sandbox defined by Dockerfile and docker-compose.yml
├── indexer/          Follows Dome Registry contract events into PostgreSQL
└── registry-client/  Thin wrapper over the bindings generated in dome-contracts

deploy/
└── egress-proxy/     The GitHub-only proxy that is the workers' only way off their network

test/
├── fixtures/         INERT look-alikes only, one folder per scenario
├── corpus/           Known-honest public repos used for false-positive runs
└── sandbox/          Docker test proving a worker cannot reach hosts other than GitHub

openapi.json          Generated from the server route schemas (pnpm openapi)
packages/engine/rules.json   Generated rule catalogue: id, level, title, description, docsUrl

docs/
├── rules/            One page per rule: what, why, references, false positives
├── api.md
├── deployment.md
├── incident-response.md
└── writing-a-rule.md

.dome.yml             We scan ourselves on every PR
```

Each package is published or deployed on its own:

| Layer | Packages | Used by |
|---|---|---|
| Detection | `engine`, `intel` | everything else |
| Developer tooling | `cli` | developers on their own machines |
| CI | `action` | maintainers, in their repos' CI |
| Service | `server`, `worker` | the web app (`dome-frontend`) and the GitHub App |
| Registry | `indexer`, `registry-client` | the server, to serve registry data fast and to publish attestations |

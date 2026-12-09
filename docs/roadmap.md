# Roadmap

Each milestone builds on the one before. Items marked *planned* do not exist yet.

- [x] **M1 Engine:** walker, git object reader, JSONC parser, finding model, text/JSON reporters, `autorun` rules
- [x] **M2 CLI + Action:** `dome scan`, `dome sweep`, `dome init`, `dome intel`, the GitHub Action with job summary and `report`/`enforce` modes
  - [ ] PR labels from the Action (*planned*)
  - [ ] The Action has no `config` input: `.dome.yml` is always read from the base commit so a pull request cannot loosen its own checks (intentional)
- [x] **M3 Payloads:** font header checks, JS tokenizer, config-tail detection, SARIF, fork-safe comment workflow
- [x] **M4 API + workers:** REST API, job queue, sandboxed workers, scan of public repos for the web app
- [x] **M5 Registry:** indexer, `registry-client`, `dome intel update`, attestation publishing
- [ ] **M6 GitHub App:** org-wide install, scheduled sweeps, force-push/unsigned-commit alerts
  - [x] Signed webhook intake: `pull_request` and default-branch `push` deliveries on public repos queue scans
  - [ ] GitHub App authentication, install flow and posting results back to GitHub (*planned*)
  - [ ] Private repositories (*planned*)
  - [ ] Scheduled org-wide sweeps (*planned*)
  - [ ] Force-push and unsigned-commit alerts (*planned*)
- [ ] **Release readiness**
  - [x] CI (lint, typecheck, tests with an engine coverage floor, action bundle diff-check, images, informational corpus and sandbox jobs, CodeQL, OpenSSF Scorecard, self-scan), actions pinned by SHA, `CODEOWNERS`, changesets and a changelog, one docs page per rule, and guides for rules, incident response, deployment and the API
  - [x] `openapi.json` and `rules.json` for `dome-frontend`; registry bindings from `dome-contracts` vendored
  - [ ] Branch rules on `main` (signed commits, required checks, code-owner review) and a maintainers team in `CODEOWNERS` (*maintainer action*)
  - [ ] Replace `REPLACE_WITH_RELEASE_SHA` in `packages/action/examples/` with the first release commit (*planned*)
  - [ ] Publish `@dome-security/registry-bindings`, then drop the vendored copy (*waiting on `dome-contracts`*)

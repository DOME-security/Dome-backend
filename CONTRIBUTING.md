# Contributing to dome-backend

Contributions come through the Stellar Wave Program on Drips. Find an issue labelled `Stellar Wave`, apply in the [Drips Wave app](https://www.drips.network/wave) and wait to be assigned before starting. See the [Drips Wave Terms and Rules](https://docs.drips.network/wave/terms-and-rules).

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Bug reports, false positives and detection requests each have an issue form; security problems go through [private reporting](SECURITY.md).

## Setup

Requirements: Node 22+, pnpm, Docker (for PostgreSQL and workers).

```bash
pnpm install --ignore-scripts   # this repo never relies on install scripts
pnpm build
pnpm lint
pnpm test
```

`pnpm test:corpus` runs the false-positive check against known-honest repos. `pnpm test:sandbox` (Docker and internet) proves the worker container cannot reach hosts other than GitHub. `pnpm dev:server` starts the API on :8080 with a local PostgreSQL.

## Pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/), one per logical change, and sign your commits (`main` requires signatures).
- Every PR needs tests. Fixtures must be inert look-alikes, never working malware.
- A new rule needs a rule file with fixtures and tests, and a regenerated docs page (`pnpm docs:rules`). See [docs/writing-a-rule.md](docs/writing-a-rule.md).
- A rule change needs a `pnpm test:corpus` run showing no new false blocks.
- A new endpoint needs route schemas, an entry in [docs/api.md](docs/api.md), and a regenerated `openapi.json` (`pnpm openapi`).
- A change to behaviour needs a changeset (`pnpm changeset`); see [.changeset/README.md](.changeset/README.md).
- Known-bad hashes, domains and packages belong only in `packages/intel` data files.

## What gets a PR closed

Real malware, real obfuscated payloads, or live attacker URLs in an executable position. Such PRs are closed and reported.

## Design constraints

The engine reads untrusted repositories, so it must never execute, evaluate or `require` scanned content, must parse in linear time (no backtracking regular expressions on untrusted input), must never treat a failed read as clean, and must never quote text chosen by the scanned repo in a verdict.

## Releasing (maintainers)

Releases are cut from `main` by tag. The repository is in changesets
**pre-release mode** (`.changeset/pre.json`, tag `beta`), so versions come out as
`X.Y.Z-beta.N` and npm publishes them under the `beta` dist-tag until a
maintainer runs `pnpm changeset pre exit`.

1. On a branch, run `pnpm release:version`. It applies the pending changesets,
   then regenerates the engine `VERSION`, `openapi.json`, the rule docs and the
   committed action bundle. Open a pull request with the result and merge it.
2. Tag the merge commit with the engine version and push the tag:
   `git tag v0.2.0-beta.0 && git push origin v0.2.0-beta.0`.
3. The [`release`](.github/workflows/release.yml) workflow then:
   - checks that the tag matches the package versions, and that tests and generated files are current;
   - builds the action bundle on a release commit tagged `action-vX.Y.Z` and prints the SHA to pin;
   - creates the GitHub release with `openapi.json` and `rules.json` attached;
   - publishes `@dome-security/engine`, `intel` and `cli` to npm with provenance, from the
     `npm` environment, which holds the `NPM_TOKEN` secret and requires a maintainer's approval.

`@dome-security/registry-client` is not published until the registry bindings
it depends on are on npm. The server, worker, indexer and action packages are private.

One-time setup: create the `dome-security` organisation on npm, add an automation
token as the `NPM_TOKEN` secret of a `npm` environment with required reviewers,
and after the first publish switch each package to
[trusted publishing](https://docs.npmjs.com/trusted-publishers) so the token can be deleted.

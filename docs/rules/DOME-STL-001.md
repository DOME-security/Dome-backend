<!-- Generated from packages/engine/src/rules. Run `pnpm docs:rules` after changing a rule. -->

# DOME-STL-001: Code reads Stellar CLI identities

| Category | Default level |
|---|---|
| `stellar` | 🟠 review |

Code that reads Stellar CLI identities (`~/.config/stellar/identity/*.toml`, plaintext unless created with `--secure-store`) or runs `stellar keys secret` to print them.

## Why it matters

Stellar CLI identities are stored as plaintext TOML files containing secret keys unless created with `--secure-store`. A project file has no reason to read them, and code that reads them and talks to the network can drain accounts. Malware does not need the folder path either: `stellar keys secret <name>` (alias `show`, `--phrase` for the seed phrase) prints any identity the CLI can see, including the default one, so the rule also looks for that command in code, scripts, npm scripts, VS Code tasks, dev container hooks and workflows. An install script that prints keys is never honest and blocks.

## What Dome reports

- Project code refers to the Stellar CLI identity folder, where secret keys are stored.
- Project code refers to the Stellar CLI identity folder and also makes network requests.
- Project code or a project command runs the Stellar CLI to print an identity's secret key or seed phrase.
- Project code runs the Stellar CLI to print an identity's secret key or seed phrase and also makes network requests.
- An install script runs the Stellar CLI to print an identity's secret key or seed phrase.

Reasons are fixed text. A finding never quotes the scanned repository.

## False positives

Stellar developer tooling that manages identities on purpose, and deploy scripts that pass a key to another tool with `$(stellar keys secret …)`. Prefer `--source-account <identity>`, which never prints the key.

Accept a reviewed finding with a hash-pinned entry in `.dome.yml` (`dome scan . --explain` prints one). Editing the file invalidates the exception.

## References

- [Stellar CLI key storage](https://developers.stellar.org/docs/tools/cli/agent-cli/reference/architecture)

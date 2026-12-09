<!-- Generated from packages/engine/src/rules. Run `pnpm docs:rules` after changing a rule. -->

# DOME-STL-002: Code reads browser wallet extension storage

| Category | Default level |
|---|---|
| `stellar` | 🟠 review |

Code that reads browser wallet storage from a project file: any extension's storage, and the Freighter, xBull and Albedo vaults by name.

## Why it matters

Developer-targeting malware collects browser extension storage to steal wallet vaults. Stellar wallets keep theirs in the browser profile: Freighter and xBull in extension storage under their extension IDs, Albedo in `localStorage` on the albedo.link origin. Application code talks to a wallet through its page API (`@stellar/freighter-api`, the Albedo intent library) and never needs its files on disk. A file that names a Stellar wallet's storage identifier together with a browser profile path is looking for that vault, and blocks.

## What Dome reports

- Project code refers to browser extension storage, where wallet extensions keep their vaults.
- Project code refers to browser extension storage and also makes network requests.
- Project code refers to a Stellar wallet (Freighter, xBull or Albedo) by its browser storage identifier.
- Project code refers to browser profile storage and to a Stellar wallet (Freighter, xBull or Albedo) by its storage identifier.

Reasons are fixed text. A finding never quotes the scanned repository.

## False positives

Browser automation and extension development tooling, such as end-to-end tests that load Freighter into a test browser (test folders are skipped). Links to a wallet's store page are not reported.

Accept a reviewed finding with a hash-pinned entry in `.dome.yml` (`dome scan . --explain` prints one). Editing the file invalidates the exception.

## References

- [Microsoft: Developer-targeting campaign using malicious Next.js repositories](https://www.microsoft.com/en-us/security/blog/2026/02/24/c2-developer-targeting-campaign/)
- [Abstract Security: Tracking the VS Code tasks infection vector](https://www.abstract.security/blog/contagious-interview-tracking-the-vs-code-tasks-infection-vector)
- [Freighter on the Chrome Web Store](https://chromewebstore.google.com/detail/freighter/bcacfldlkkdogcmkkibnjlakofdplcbk)
- [xBull Wallet on the Chrome Web Store](https://chromewebstore.google.com/detail/xbull-wallet/omajpeaffjgmlpmhbfdjepdejoemifpe)
- [Albedo: accounts kept in browser localStorage](https://github.com/stellar-expert/albedo/blob/master/frontend/src/storage/storage-provider.js)

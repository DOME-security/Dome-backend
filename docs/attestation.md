# On-chain attestation

Dome writes the result of a default-branch scan to the **Dome Registry**, a
Soroban contract on Stellar ([DOME-security/Dome-contracts](https://github.com/DOME-security/Dome-contracts)).
Anyone can then check a repository's verdict at a commit without trusting
Dome's API: the attestation records the commit, the verdict, the scanner
version, the rule-set hash and the SHA-256 of the full report.

**Status: testnet only.** The registry has not been independently reviewed.
See the contract id in Dome-contracts [`docs/deployments.md`](https://github.com/DOME-security/Dome-contracts/blob/main/docs/deployments.md).

## Which scans are attested

`ATTESTATION_POLICY` decides, on the API server that holds the signing key:

| Value | Attested |
|---|---|
| `wave` (**default**) | Default-branch scans of public repositories on the Stellar Wave list |
| `all` | Every default-branch scan |
| `off` | Nothing |

Pull-request scans are never attested. Scans the policy leaves out stay in
the API with `attestation: null`; they are not marked failed.

The Stellar Wave list is [`packages/server/data/wave-repos.txt`](../packages/server/data/wave-repos.txt):
one `owner/repo` or `owner/*` per line. Operators can point
`WAVE_REPOS_FILE` at their own copy and add entries with `WAVE_REPOS`
(comma-separated). To add a repository to the bundled list, open a pull
request that links its listing in the [Stellar Wave Program](https://www.drips.network/wave).
Only public repositories belong there: the publication policy never writes
private repository names, even hashed.

Without `REGISTRY_SIGNER_SECRET` nothing is published, whatever the policy.

## The flow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (CLI, web app, webhook)
    participant API as API server
    participant DB as PostgreSQL
    participant W as Scan worker (sandboxed)
    participant R as Dome Registry (Soroban, testnet)
    participant I as Indexer

    C->>API: POST /v1/scans {url}
    API->>DB: queue scan
    W->>DB: claim scan
    W->>W: read repository as git objects (never executed)
    W->>DB: store report, verdict, commit; queue for attestation unless a PR scan
    loop every 15 s
        API->>DB: pending attestations (block results only after a 72 h hold)
        alt repository allowed by ATTESTATION_POLICY
            API->>R: attest(owner, repo, commit, verdict, scanner, rulesHash, reportHash)
            R-->>API: transaction hash
            API->>DB: mark published (tx)
        else not allowed
            API->>DB: take out of the queue (no attestation)
        end
    end
    I->>R: read contract events
    I->>DB: mirror attestations
    C->>API: GET /v1/repos/{owner}/{repo}
    API-->>C: latest scan + latest on-chain attestation
```

1. **Scan.** A worker scans the default branch in a sandbox with no
   credentials (see [deployment.md](deployment.md#the-worker-sandbox)).
2. **Hold.** A `block` result waits 72 hours before it is published, so the
   maintainers can be told privately first (publication policy rule 2).
   Telling them is a human step.
3. **Attest.** The API signs with `REGISTRY_SIGNER_SECRET`, an attester the
   registry admin has authorised. Workers never see the key.
4. **Index.** The indexer mirrors registry events into PostgreSQL, so
   `GET /v1/repos/{owner}/{repo}` returns what is on chain, not just what
   the API meant to write.

## Verifying an attestation yourself

The report hash is the SHA-256 of the canonical JSON report (`reportHash` in
`GET /v1/scans/{id}`). To check that the API and the chain agree:

1. Fetch the scan and recompute the hash of `report` (see
   [`packages/server/src/report-hash.ts`](../packages/server/src/report-hash.ts)).
2. Compute the repository id the contract uses: the SHA-256 of
   `github.com/<owner>/<repo>` in lower case
   ([`repoIdOf`](../packages/registry-client/src/schema.ts)).
   ```bash
   REPO_ID=$(printf '%s' "github.com/<owner>/<repo>" | tr 'A-Z' 'a-z' | sha256sum | cut -d' ' -f1)
   ```
3. Read the newest attestation from the contract and compare the commit,
   verdict, rule-set hash and report hash. Reading is a simulation, so no
   key is needed beyond any funded testnet identity as the source:
   ```bash
   stellar contract invoke --id <CONTRACT_ID> --network testnet --source-account <identity> --send=no \
     -- latest --repo "$REPO_ID"
   ```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `STELLAR_RPC_URL`, `REGISTRY_CONTRACT_ID`, `STELLAR_NETWORK_PASSPHRASE` | unset | Where the registry is; set all three or none |
| `REGISTRY_SIGNER_SECRET` | unset | Attester key. Unset: nothing is published |
| `ATTESTATION_POLICY` | `wave` | `wave`, `all` or `off` |
| `WAVE_REPOS_FILE` | bundled list | Replaces `packages/server/data/wave-repos.txt` |
| `WAVE_REPOS` | empty | Extra `owner/repo` or `owner/*` entries, comma-separated |

Use a dedicated testnet key for `REGISTRY_SIGNER_SECRET`, keep it in your
host's secret store, and never commit it. Dome scans for committed Stellar
keys (DOME-STL-003) — including in this repository.

## What an attestation does not mean

`clean` means "no known pattern found at this commit with this rule set",
never "safe". See the contract's
[publication policy](https://github.com/DOME-security/Dome-contracts/blob/main/docs/publication-policy.md)
for what Dome writes on chain and how entries are retracted.

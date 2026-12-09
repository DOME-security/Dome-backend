# stellar-wallet-vault-task

A repository whose VS Code task runs on folder open and starts a script that
names Freighter's on-disk vault (its extension storage folder) — the first
step of the wallet-draining "contagious interview" repositories. Inert: the
script only builds the path string and prints `DOME_FIXTURE`. It reads nothing
and sends nothing.

Expected: DOME-VSC-001 (task runs on folder open) and DOME-STL-002
(`stellarVault`), blocking.

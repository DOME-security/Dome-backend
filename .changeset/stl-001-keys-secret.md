---
'@dome-security/engine': minor
---

DOME-STL-001 now also finds code and project commands that run `stellar keys secret` (or `show`, or the `soroban` equivalents) to print an identity's secret key or seed phrase: in JS, Python, Ruby, Go, Rust and shell files, npm scripts, VS Code tasks, dev container hooks and workflow steps. An install script that does it blocks.

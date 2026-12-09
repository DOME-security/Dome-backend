## What and why

<!-- One concern per pull request. Link the issue: "Closes #123". -->

## How it was tested

<!-- Commands you ran and what they printed. -->

## Checklist

- [ ] `pnpm lint && pnpm build && pnpm test` pass locally
- [ ] Tests cover the change
- [ ] Fixtures are inert look-alikes: no working payloads, no live attacker URLs, no real secret keys
- [ ] New or changed rule: rule docs regenerated (`pnpm docs:rules`) and `pnpm test:corpus` shows no new false blocks
- [ ] New or changed endpoint: route schemas, `docs/api.md` and `openapi.json` (`pnpm openapi`) updated
- [ ] Engine or action change: action bundle rebuilt (`pnpm --filter @dome-security/action bundle`)
- [ ] Behaviour change: changeset added (`pnpm changeset`)
- [ ] Nothing in this change executes, evaluates or `require`s scanned content

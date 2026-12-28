@AGENTS.md

# Monet

Monet manages Claude seats for Hack Club HQ teams. The whole brief is `docs/SCOPE.md`. This repo is public and the brief describes internal systems, so git ignores that file: never commit it or quote those parts. If it is missing, ask Barnav for the "Monet scope" doc. Read it before you start, and read [docs/DECISIONS.md](docs/DECISIONS.md) for what changed since.

## Isolation rules

The current Slack bot keeps handling payments. This project must not read from, write to or sign in to any live system except Hack Club Auth, for sign-in only, and its own Airtable base.

- Never add a live HCB, Slack or Anthropic credential to the project, its server or its environment. The app refuses to start if it finds one, or if a live flag is on.
- All outgoing web requests go through `src/server/outbound.ts`, which allows only localhost, auth.hackclub.com and api.airtable.com.
- HCB and Slack are local fakes until cutover is approved.
- Never use the Loops API: Hack Club forbids it. Email goes through columns in the Airtable base. They start with `Dry run - ` until cutover, because Email Tools picks up `Loops - `.
- Only the live site writes to the Airtable base. Never put sample people in it. Only team names and purposes come back from it: money, seats and roles are decided in Postgres.
- Bill codes start with `CM-`, never `PAY-` or `REC-`.
- Never commit a real member list, CSV or ledger. All sample people are invented.
- Never automate claude.ai, and never sign in to HCB or Slack for this project. Orchard is only for deploying Monet, when Barnav asks for it. Never touch another project there.

## Working here

- Finish one build step in the scope, with passing tests and a commit, before the next. Stop where it says Stop.
- Interface text lives in `src/lib/copy.ts`. Use Kumo components and color tokens only.
- Always write "Hack Club".
- Checks: `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun test` (needs `docker compose up -d`).

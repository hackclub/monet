# Monet

One place for Hack Club HQ sponsors to manage their team's Claude seats and pay for them from HCB. Choices made along the way are in [docs/DECISIONS.md](docs/DECISIONS.md).

Built with the T3 Stack: Next.js, tRPC, Drizzle, Tailwind and better-auth, with Cloudflare's Kumo components.

## Run it

```sh
bun install
cp .env.example .env.local    # then fill in BETTER_AUTH_SECRET
docker compose up -d --wait
bun dev
```

Open http://localhost:3000. To fill an empty local database with invented teams, run `bun run db:seed`. The database is brought up to date when the server starts. From another machine, tunnel first: `ssh -L 3000:127.0.0.1:3000 <host>`.

## Daily billing

`bun run billing:daily` does one day of billing: it sends bills, starts charges, warns people, suspends unpaid seats and lists refunds. Everything it would send is written down as a dry run. With a local database, `--date 2027-01-15` pretends it is another day.

`bun run hcb:sync` asks HCB how transfers are going, counts donations and hands messages to Slack. HCB and Slack are stand-ins that live in the local database: connecting HCB on the Billing page opens a page that says it is pretend, and no money moves.

## MCP server

Claude and other apps can connect at `/api/mcp`. The address and connected apps are on the MCP servers page, under "Connect this app". To try it locally: `claude mcp add --transport http monet http://localhost:3000/api/mcp`.

Tools that change something only prepare it. Anything about money, seats or teams has to be confirmed on the website.

## Sign-in

Monet only signs people in with Hack Club Auth. Create an app at https://auth.hackclub.com with:

- Redirect URI: `http://localhost:3000/api/auth/callback/hackclub`
- Scopes: `openid`, `profile`, `email`, `slack_id`, `groups`

Put its ID and secret in `.env.local`. Roles come from the entitlements `claude-sponsor`, `claude-operator` and `claude-owner`, which the directory must expose to the app. To get them:

1. Mark the app HQ official and give it the `groups` scope.
2. File an infra ticket under "Hack Club Auth (internal)" asking for the three entitlements and who belongs in each.
3. Add them on the app's Groups & Access tab, keeping the default claim names.

Until those exist, set `TEMPORARY_ROLES` to a list such as `ident!abc=sponsor,ident!def=owner`. The IDs are in the "HCA ID" column of a directory group's CSV export. Never commit that file or the list. Everyone else who signs in is a member.

Roles are read again at each sign-in, and sessions last a day.

## Deploy

See [docs/DEPLOY.md](docs/DEPLOY.md). To try the production image here:

```sh
docker build -t monet .
bun run smoke monet    # starts it against an empty database, checks it, then cleans up
```

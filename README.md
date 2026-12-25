# Monet

One place for Hack Club HQ sponsors to manage their team's Claude seats and pay for them from HCB. The brief is in [docs/SCOPE.md](docs/SCOPE.md).

Built with the T3 Stack: Next.js, tRPC, Drizzle, Tailwind and better-auth, with Cloudflare's Kumo components.

## Run it

```sh
bun install
cp .env.example .env.local    # then fill in BETTER_AUTH_SECRET
docker compose up -d --wait
bun --env-file=.env.local run db:migrate
bun dev
```

Open http://localhost:3000. From another machine, tunnel first: `ssh -L 3000:127.0.0.1:3000 <host>`.

## Sign-in

Monet only signs people in with Hack Club Auth. Create an app at https://auth.hackclub.com with:

- Redirect URI: `http://localhost:3000/api/auth/callback/hackclub`
- Scopes: `openid`, `profile`, `email`, `slack_id`, `groups`

Put its ID and secret in `.env.local`. Roles come from the entitlements `claude-sponsor`, `claude-operator` and `claude-owner`, which the directory must expose to the app. To get them:

1. Mark the app HQ official and give it the `groups` scope.
2. File an infra ticket under "Hack Club Auth (internal)" asking for the three entitlements and who belongs in each.
3. Add them on the app's Groups & Access tab, keeping the default claim names.

Roles are read again at each sign-in, and sessions last a day.

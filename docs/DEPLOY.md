# Deploying Monet

Orchard builds `main` with the `Dockerfile` and runs it at https://claude.hackclub.com. Agents may do the Orchard steps when Barnav asks, and only in the `monet` project.

## First deploy

### 1. Make a production app in Hack Club Auth

Keep it separate from the development app. Give it the scopes `openid`, `profile`, `email`, `slack_id` and `groups`. The `groups` scope needs the app marked HQ official. Its redirect URI is `https://claude.hackclub.com/api/auth/callback/hackclub`.

### 2. Make the project and database

1. Create a project called `monet`.
2. Add a Postgres 18 database called `monet-db`. Leave public access off.

### 3. Add the app

1. Deploy `hackclub/monet` from GitHub: branch `main`, using the `Dockerfile`.
2. Set port 3000, one replica, 250m CPU and 512 MiB memory. Raise the memory if it restarts.
3. Add the domain `claude.hackclub.com` with SSL, and point it at Orchard with a CNAME to `a.ingress.tier2.infra.hackclub.com` in the `hackclub/dns` repo. Leave Orchard's own login page off, because it would block Monet's MCP server.
4. Turn on the health check with the path `/api/health`, and turn on auto-deploy. Both are off by default.

### 4. Set the variables

| Name                     | Value                                                                              | Secret |
| ------------------------ | ---------------------------------------------------------------------------------- | ------ |
| `DATABASE_URL`           | The private connection address of `monet-db`                                       | Yes    |
| `BETTER_AUTH_URL`        | `https://claude.hackclub.com`, with no slash at the end                            | No     |
| `BETTER_AUTH_SECRET`     | From `~/Keys/monet/production.env` on Lioness. Never reuse the one in `.env.local` | Yes    |
| `HACKCLUB_CLIENT_ID`     | From the production app                                                            | No     |
| `HACKCLUB_CLIENT_SECRET` | From the production app                                                            | Yes    |
| `DRY_RUN`                | `true`                                                                             | No     |
| `LIVE_HCB`               | `false`                                                                            | No     |
| `LIVE_SLACK`             | `false`                                                                            | No     |
| `LIVE_SEATS`             | `false`                                                                            | No     |
| `AIRTABLE_TOKEN`         | From `~/Keys/monet/airtable.env` on Lioness                                        | Yes    |
| `AIRTABLE_BASE_ID`       | From the same file                                                                 | No     |
| `TEMPORARY_ROLES`        | Only until the entitlements exist, such as `ident!abc=owner`                       | Yes    |

Monet refuses to start if any other `LIVE_` variable is set, or if it finds an HCB, Slack or Anthropic credential.

### 5. Check it

- `https://claude.hackclub.com/api/health` says `ok`.
- Signing in lands on the overview, with the "Dry run" badge at the top.
- `https://claude.hackclub.com/api/mcp` answers 401 without a token.
- The log has no line starting with "Monet refused to start" or "Monet could not update its database".

### 6. Add the scheduled jobs

They run in the app's image, with the same variables as the app and overlapping runs forbidden. Each prints one line with what it did, and all are safe to run again.

| Command                 | When                   | What it does                                                                              |
| ----------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| `bun run airtable:sync` | Every 5 minutes        | Copies teams, seats and bills to Airtable, and brings back edited team names and purposes |
| `bun run billing:daily` | Every day at 15:00 UTC | Sends bills, charges, warns and suspends, after counting new donations                    |
| `bun run hcb:sync`      | Every hour at :30      | Asks HCB how transfers are going, counts donations, hands over messages                   |

If `billing:daily` fails with `DonationsUnreadError`, an admin on the clearinghouse's team has to connect HCB on the Billing page. Then run it again.

### 7. Set up email

Hack Club forbids using the Loops API. Monet fills in columns on the `Users` table of its Airtable base, [Email Tools](https://github.com/hackclub/email-tools) copies them to Loops, and Loops workflows send the emails.

1. `bun run airtable:columns` adds the columns, and the tables that `airtable:sync` fills. It is safe to run again.
2. During the dry run the columns start with `Dry run - `, which Email Tools ignores, so nobody gets an email.
3. At cutover the columns start with `Loops - `. Make one workflow in Loops for each of `monetBillAt`, `monetChargeFailedAt`, `monetFinalNoticeAt` and `monetSuspendedAt`, triggered every time that property changes. Then give Email Tools access to the base.

People who unsubscribed from Hack Club email get none of these, and Monet cannot see that. Slack stays the main way people hear about bills.

### 8. Set up the Airtable copy

Run `bun run airtable:columns` before the first `airtable:sync`, and again whenever a release adds a column. If a table still goes by another column than Monet needs, it is renamed to `Teams (old)`, for example, and a new one is made. The next sync fills it. Notes stay behind in the old table, which you can then delete. Each column's description in Airtable says whether people can edit it. If someone renames or deletes a column, the sync fails with `Airtable answered 422` until the column is back, and nothing in Monet changes.

## Everyday

- **Release:** merge a passing pull request into `main`. The new version takes traffic once its health check passes.
- **Undo:** redeploy the last good build in Orchard.
- **Migrations:** they run when the server starts, one server at a time. Each must also work with the version before it, so undoing is safe: add columns first, and remove old ones in a later release. To run them by hand, use `bun run db:migrate` in the app's image.

## Before real data goes in

- [ ] Check who can open the Orchard project
- [ ] Schedule daily database backups, and restore one to check it works
- [ ] Set up the session revoker webhook in Hack Club Auth
- [ ] Get the entitlements exposed to the production app, then remove `TEMPORARY_ROLES`

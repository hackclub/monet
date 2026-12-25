# Decisions

Answers and changes made since [SCOPE.md](SCOPE.md), newest last.

## 2026-12-25

| Decision                                                                                                                                                         | Who         | Why                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build on the T3 Stack: tRPC and Drizzle inside a `src/` layout, from create-t3-app 7.40.0                                                                        | Barnav      | Asked for when the build started. It replaces server actions and raw SQL from the r2-manager structure. Kumo, oxlint, oxfmt, Bun and better-auth stay as scoped |
| Package versions follow the scope, not create-t3-app, which still installs Next.js 15 and Zod 3                                                                  | Claude Code | The scope names Next.js 16.5 and React 19.3                                                                                                                     |
| Hack Club Auth sign-in, the start-up check and the request guard were built during step 1                                                                        | Barnav      | Asked for mid-build. The scope wants the guard in place before sign-in                                                                                          |
| Ask for `openid profile email slack_id groups`, not `basic_info`                                                                                                 | Claude Code | In the Hack Club Auth source, `basic_info` also covers phone number and birthdate, which Monet does not need                                                    |
| Keep no Hack Club Auth tokens after sign-in                                                                                                                      | Claude Code | Nothing uses them, and better-auth stores ID tokens unencrypted                                                                                                 |
| Sessions last one day and are not extended                                                                                                                       | Claude Code | Roles are read at sign-in, so this limits how long a removed entitlement keeps working                                                                          |
| Roles come only from entitlements in the `groups` claim, following the [directory guide for app builders](https://auth.hackclub.com/docs/directory-app-builders) | Barnav      | Apps cannot use a directory group such as Full-timers directly. A group can be a member of an entitlement, so teams are added there and Monet does not change   |

## Open

- Who belongs in `claude-sponsor`. Putting the Full-timers group in it would make every full-timer a sponsor.
- Whether to require an entitlement to sign in at all. Requiring a staff-only one would lock out members who are not staff but have a seat. With no requirement, anyone with a Hack Club account can sign in as a member.
- Losing an entitlement does not end a Monet session, which can last up to a day. Before real data goes in, add the directory's session revoker webhook. It needs a public address, so it belongs with step 3.
- Which Overview version to build on: A (Statement) or B (Timeline). See [TASTE.md](TASTE.md).
- The repo is public on GitHub, but the scope says private. Nothing should be pushed until that is settled, because SCOPE.md describes internal systems and names people.
- The overview pages open without signing in, since they hold sample data only. Step 2 closes them.

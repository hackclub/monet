# Taste

Patterns from Barnav's Raindrop bookmarks tagged `design`, read on 25 December 2026. 36 of the 57 were opened and looked at, newest and highlighted first, favoring tools. Wealthsimple blocked the visit and Resend Studio showed only an email address, so neither is used. Raindrop was only read.

Most of these are marketing pages, not dashboards. The patterns below are the parts that carry over to a tool.

## Patterns

### 1. Say the answer in one sentence, then explain it quietly

A strong first sentence, with a second one in gray beside it.

- Seen in: [beUI](https://beui.dev/), [Glyph](https://glyph.software/), [Droppy](https://getdroppy.app/), [Mintlify](https://www.mintlify.com/)
- Screen: Overview, version A
- Changes from the dry run: "$88.00 is due on January 19" replaces the row of four number tiles.

### 2. Show the real rows

The product itself is the picture: actual payments with a status and an amount.

- Seen in: [Evervault](https://evervault.com/), [EasyUI](https://easyui.site/), [Hoplite](https://hoplite.sh/)
- Screens: Overview, Billing, Queue
- Changes from the dry run: version A sets the team out as bill lines that add up to the total, grouped by the HCB organization that pays.

### 3. Lay a process out in stages

Steps in order, each with a name and a short line under it.

- Seen in: [How a neobank is built](https://gap.how/neobank), [sticky](https://sticky.hackclub.com/) (highlighted)
- Screens: Overview, version B, and later the Queue
- Changes from the dry run: the billing simulator in the side rail becomes a timeline across the top, and each step says when it applies.

### 4. Rules instead of boxes

Thin lines separate things. Cards are kept for what matters most.

- Seen in: [GPUI](https://gpui.rs/), [Pi](https://pi.dev/), [Hermeus](https://hermeus.com/)
- Screens: every side rail
- Changes from the dry run: the rail loses its cards and uses hairlines.

### 5. One color, used for one thing

A mostly neutral page where the color marks the action.

- Seen in: [boat](https://boat.dev/), [Helium](https://helium.computer/), [designs.here](https://designs.here/)
- Screens: all
- Changes from the dry run: blue is for the main button, usage bars and today's date. Status colors appear only on status badges.

### 6. Plain words, a little warm

Short labels that say what happens to you.

- Seen in: [sticky](https://sticky.hackclub.com/) ("what do i get??", highlighted), [Pirate Ship](https://www.pirateship.com/), [Droppy](https://getdroppy.app/)
- Screens: all text, and empty states in step 6
- Changes from the dry run: "Suspend list" becomes "Seats at risk", with "Unpaid seats go to an admin" under it.

## The two versions

Barnav picked A, the Statement, on 25 December 2026.

|               | A: Statement                                | B: Timeline                              |
| ------------- | ------------------------------------------- | ---------------------------------------- |
| Opens with    | One sentence: what is due and when          | Four figures and the billing cycle       |
| Team shown as | Bill lines grouped by who pays              | One table with usage                     |
| Best at       | "What am I paying, and why?"                | "Where are we, and who needs attention?" |
| Weaker at     | Usage is left out, and large teams get long | More to read before the answer           |

## Where taste and Kumo disagree

Kumo won by default until [Closer to Claude](#closer-to-claude) settled the first and third of these:

- **Display type.** Many bookmarks use serif, mono or very large headings. Kumo keeps Inter, at 14px for content.
- **Dark first.** About a third of the bookmarks are dark only. Monet follows the system setting and has a switch.
- **Color for the mark.** Kumo's brand color is Cloudflare orange, so the mark uses Kumo's link blue.
- **Motion and illustration.** Common in the bookmarks. Left out here, since this page is about money.

## After the first review

Barnav found the bill crowded and still. Since then:

- **One line per person.** Name, seat, price. Emails moved off this page.
- **Status only when something is not normal.** Three "Active" badges said nothing, and hid the one that mattered.
- **Fold what is not needed yet.** People who pay for themselves, and what happens after a failed charge, open on request.
- **Row actions appear when a row is pointed at or focused.** Touch screens always show them.
- **Motion explains, then stops.** A highlight slides between rows, folds open smoothly and the theme fades. All of it is off when someone asks for reduced motion. How pages arrive changed later: see [Moving between pages](#moving-between-pages).

## Closer to Claude

On 28 December 2026 Barnav asked for Monet to look and work like Claude. That replaces "Kumo wins by default" for colors, type, corners and page layout. Kumo still supplies the components and how they behave.

- **Paper, not gray.** Warm ivory pages, a slightly darker sidebar, white cards. Dark mode uses Claude's warm charcoal.
- **A serif for the line that matters.** Page titles and totals. Everything else stays Inter.
- **Near-black buttons, clay for the mark.** Blue is only for focus, switches and usage bars. This replaces "blue is for the main button" in pattern 5.
- **No top bar.** The name and fold button sit at the top of the sidebar. The account, light and dark mode, and sign out sit at the bottom. "Dry run" stays in the corner of every page.
- **One column.** Sections run down the page with thin lines between rows, as in Claude's settings. The side rails are gone. Only the Members table is wider.
- **The overview opens like Claude does.** The mark, then one sentence.

Two things are deliberately not Claude's. Monet keeps its own mark, because the scope rules out Anthropic's logo. Anthropic's typefaces are licensed, so the serif is Source Serif 4, which is open.

The colors come from published write-ups of Claude's design, which are not official and differ slightly: [shadcn.io](https://www.shadcn.io/design/claude) and [WebDesignHot](https://www.webdesignhot.com/design.md/claude-ai/). claude.ai itself was not opened, because this project never automates it.

They are set on Kumo's tokens in `src/styles/globals.css`. A few rules there reach into Kumo's markup where it has no option for something. Look at buttons and dialogs again whenever Kumo is updated.

## Moving between pages

On 28 December 2026 Barnav said the loading animations between pages looked AI-made. Sections used to fade and rise one after another on every page.

- **One slide.** The whole page slides up 24px in 280ms, once. Nothing inside it moves on its own, and switching tabs does not animate.
- **Skeletons in the page's real shape.** [Skullet](https://skullet.lochie.me/) measures them from the page itself, drawn with the sample data in `src/lib/samples.ts`. They wait 150ms, so fast pages do not flash one.
- **Skeletons pulse slowly.** This is the one thing that loops, and only while something is loading.

## Clearer structure

On 28 December 2026 the interface was checked against the `unslop-ui` skill. The colors, serif titles, near-black buttons and single column from [Closer to Claude](#closer-to-claude) stay. Barnav agreed to these parts, which replace what is written above:

- **Four surfaces.** Sidebar, page, white cards, and trays sunk into them, each a visible step apart. In dark mode the page is darkest and cards are lightest.
- **Rows sit in cards.** This replaces "Rules instead of boxes". Thin lines still separate rows inside a card.
- **Breadcrumbs above the page.** This replaces "No top bar". They say where the page is. The title says what it is. Switching between parts of a page sits beside the name of those parts.
- **The sidebar folds by group.** Admin pages hang under Admin overview, with a quiet count of what is waiting.
- **Color says what kind of thing it is.** This widens "One color, used for one thing". The kinds are listed in `src/components/anchor.tsx`. They are only for lists that mix kinds and for the HCB organization that pays, never for a list of people.
- **Statuses are pills.** A seat shows one only when something is not normal. A bill always shows one, and "Paid" is green.
- **Seats are drawn, one square each.** The admin overview shows all of them, so what is left can be seen.

Spacing is 4, 8, 12, 16, 24, 32, 48 or 64px. Kumo's own buttons, tabs and inputs use 6 and 10px inside, and are left alone. Figures in columns use `tabular-nums`. It is not set for the whole page, because Inter then widens the hyphen in bill codes and web addresses.

## Someone's profile

Barnav found the first version, a table of labels with a "Change" button on every line, not sleek. Since then:

- **Who, then what it costs, then the rest.** The name and the monthly price are the two large lines.
- **The whole line opens what changes it.** An arrow says so, instead of the same word seven times.
- **Only what applies is there.** The setup link goes away once it has been used.

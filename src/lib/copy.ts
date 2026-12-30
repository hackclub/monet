// Every word the interface shows lives here. This is placeholder text: a person rewrites it before launch.
import { formatCents, formatDay, formatLongDay } from "./format";
import type { StepId } from "./billing/calendar";
import type { PageName } from "./pages";
import type { Seat } from "./seats";

/** On the last day before renewal there is nothing left to charge for. */
const now = (cents: number) => (cents === 0 ? "Nothing" : formatCents(cents));
const seats = (n: number) => `${n} ${n === 1 ? "seat" : "seats"}`;
const seatNames: Record<Seat, string> = { standard: "Standard", premium: "Premium" };

type Message = { code?: string; cents?: number; count?: number; name?: string };

export const copy = {
  app: { name: "Monet", description: "Claude seats and bills for Hack Club HQ teams" },
  nav: {
    label: "Main",
    team: "Your team",
    organization: "Hack Club",
    admin: "Admin",
    waiting: (n: number) => `${n} waiting`,
  },
  pages: {
    overview: { title: "Overview" },
    team: { title: "Team" },
    billing: { title: "Billing", detail: "Your bills, and what pays for them." },
    mcpServers: {
      title: "MCP servers",
      detail: "Servers anyone at Hack Club HQ can use in Claude.",
    },
    activity: { title: "Activity", detail: "Changes and messages, newest first." },
    adminOverview: { title: "Admin overview" },
    queue: { title: "Queue" },
    members: { title: "Members", detail: "Everyone with a seat, and who pays for it." },
    mcpRequests: { title: "MCP requests" },
  } satisfies Record<PageName, { title: string; detail?: string }>,
  team: { defaultName: (name: string) => `${name}'s team` },
  errors: {
    noFreeSeats: "All 150 seats are taken. Remove someone, or wait for an admin to free a seat.",
    notInTrial: "This only works during the trial.",
    alreadyHasSeat: "That email already has a seat, or is waiting for one.",
    onAnotherTeam: "That person is on another team. Ask to move them instead.",
    stillLeaving: "An admin is still taking away this person's old seat. Try again after that.",
    noSuchMember: "That member does not exist.",
    noSuchTeam: "That team does not exist.",
    noSuchRequest: "That request does not exist.",
    noSuchBill: "That bill does not exist.",
    noSuchRefund: "That refund does not exist.",
    noSuchTask: "That change is no longer in the queue.",
    taskChanged: "This change is different now. Check it again before you mark it as done.",
    nothingToFix: "Nothing needs fixing here anymore.",
    alreadyAdopted: "Someone on your list is already on a team, or has left Claude. Pick again.",
    olderList: "This file is older than the last member list. Export a new one.",
    noName: "Enter a name.",
    ownName: "Their name comes from their Hack Club account, so it cannot be changed here.",
    noPurpose: "Say what this person will use Claude for.",
    noActiveSeat: "This person does not have a seat to change.",
    sameSeat: "They already have that seat.",
    sameTeam: "They are already on that team.",
    alreadyAsked: "That has already been asked for.",
    alreadyAnswered: "Someone has already dealt with this.",
    alreadyMoved: "They have moved to another team since this was asked.",
    upgradeBeingPaid: "An upgrade is being paid for right now. Try again once it finishes.",
    otherSponsorMustAccept: "The other sponsor has to accept this.",
    noOwnSeat: "You do not have a seat yet.",
    changeGone: "This change was already answered, or is more than an hour old. Ask for it again.",
    changeDifferent:
      "Something changed since this was asked, so it was not done. Ask for it again.",
    notTheirSource: "That HCB organization belongs to someone else.",
    nothingToPay: "This person has no unpaid bill.",
    remindedToday: "They already got a reminder today.",
    planBeingPaid: "Months ahead are being paid for right now. Try again once that finishes.",
    planRunning: "This seat is already paid for months ahead.",
    planLocksSeat: "This seat is paid for months ahead, so it cannot get smaller until that ends.",
    upgradeFirst: "Pay for the upgrade first, or undo it.",
    onlyOwnDonation: "A monthly donation can only pay for your own seat.",
    connectFirst: "Connect your HCB account first.",
    cannotSendRefund:
      "Connect your own HCB account on the Billing page first. You have to be on the team of the organization that collects the money.",
    alreadyLinked: "This person has already set up Monet.",
    badLink: "This link no longer works. Ask your sponsor for a new one.",
    tooManyLinks: "You have tried a lot of emails today. Try again tomorrow, or ask your sponsor.",
    ownLink: "Someone else has to confirm your own email.",
    noSeatWithEmail: "Nobody has a seat in Claude with that email.",
    pickTeam: "Pick a team for this seat first.",
    ownRefund: "Someone else has to approve a refund that goes to you.",
  },
  topbar: {
    dryRun: "Dry run",
    toDark: "Switch to dark mode",
    toLight: "Switch to light mode",
  },
  notFound: {
    title: "Page not found",
    description: "It does not exist, or your account cannot open it.",
    back: "Back to overview",
  },
  signIn: {
    title: "Sign in to Monet",
    description: "Use the Hack Club account your Claude seat belongs to.",
    button: "Sign in with Hack Club",
    signOut: "Sign out",
    failed: {
      title: "Could not sign you in",
      description: "Hack Club Auth did not finish signing you in. Try again.",
    },
    denied:
      "You were not signed in. Either you canceled, or this account does not have access to Monet.",
    notReady: "Sign-in is not set up on this server yet.",
  },
  account: (name: string, role: string) => `Account: ${name}, ${role}`,
  role: { member: "Member", sponsor: "Sponsor", operator: "Operator", owner: "Owner" },
  dialog: { cancel: "Cancel", close: "Close" },
  failed: {
    title: "That did not work",
    forbidden: "You are not allowed to do that.",
    unknown: "Something went wrong and nothing was changed. Try again.",
  },
  pageError: {
    title: "This page could not load",
    description: "Nothing was changed. Try again, and tell an operator if it keeps happening.",
    retry: "Try again",
  },
  loading: "Loading",
  seat: seatNames,
  status: {
    requested: "Asked for",
    awaiting_payment: "Waiting for payment",
    queued: "Waiting for an admin",
    invited: "Invited, not joined yet",
    active: "Active",
    suspended: "Suspended",
    removed: "Removed",
  },
  billKind: { renewal: "Renewal", upgrade: "Upgrade", new_seat: "New seat", plan: "Months ahead" },
  billStatus: { open: "Not paid", charging: "HCB is reviewing", paid: "Paid" },
  hold: {
    no_source: "No HCB organization to charge",
    autopay_off: "Autopay is off",
    over_cap: "Over your monthly limit",
  },
  answer: { accept: "Accept", decline: "Decline", accepted: "Accepted", declined: "Declined" },
  overview: {
    addMember: "Add member",
    you: "you",
    recentBills: "Recent bills",
    bill: (kind: string, name: string) => `${kind}, ${name}`,
    yourSeat: "Your seat",
    perMonth: "a month",
    coveredBy: (name: string) => `Paid by ${name}`,
    noSeat: {
      title: "You do not have a Claude seat",
      sponsor: "Add yourself or someone on your team.",
      member: "Ask your sponsor to add you.",
    },
  },
  seatMenu: {
    label: (name: string) => `Actions for ${name}`,
    seat: "Change seat",
    payer: "Change who pays",
    move: "Move to another team",
    purpose: "Change purpose",
    addPurpose: "Add a purpose",
    noPurpose: "No purpose yet",
    suspend: "Suspend",
    remove: "Remove",
    switchesTo: (seat: string, day: string) => `${seat} from ${formatDay(day)}`,
    upgrading: "Upgrade not paid yet",
    plan: "Change how it is paid",
    paidUntil: (day: string) => `Paid until ${formatLongDay(day)}`,
    openPlan: (months: number) => `${months} months ahead, not paid yet`,
    donation: {
      active: "Monthly donation",
      waiting: "Monthly donation not started",
      start: "Start donation",
    },
    notLinked: "Has not set up Monet yet",
  },
  add: {
    title: "Add member",
    description: "Nothing happens in Claude until the seat is paid for.",
    team: "Team",
    self: "This seat is for me",
    name: "Name",
    email: "Claude email",
    purpose: "What will they use Claude for?",
    purposeHint:
      "Such as a project, or personal use. Admins use it to decide who keeps a seat when they run out.",
    emailHint: "The email they use for Claude. It can differ from their Hack Club email.",
    seat: "Seat",
    payer: "Who pays",
    sponsorPays: "I'll handle billing for this person",
    teamPays: "Their sponsor pays",
    theyPay: "They'll handle their own billing",
    today: (cents: number, monthly: number, renews: string) =>
      `${now(cents)} now, then ${formatCents(monthly)} a month from ${formatLongDay(renews)}`,
    submit: "Add member",
    done: ({ code, cents, had }: { code: string | null; cents: number; had: Seat | null }) => {
      if (had && cents > 0)
        return `Added. They already have ${seatNames[had]}, so only the upgrade is billed: ${formatCents(cents)}`;
      if (had) return `Added. They already have ${seatNames[had]}, so nothing is due until renewal`;
      return cents === 0
        ? "Added. Nothing to pay until renewal."
        : `Added. Bill ${code} is ${formatCents(cents)}.`;
    },
  },
  changeSeat: {
    title: (name: string) => `Change seat for ${name}`,
    description: "Upgrades are billed today. Moving to Standard waits for renewal.",
    ask: "Your sponsor pays for this seat, so they are asked first.",
    current: "Current seat",
    upgrade: (cents: number) => `${now(cents)} for the rest of this month`,
    downgrade: (day: string) => `Starts on ${formatLongDay(day)}, with no refund`,
    submit: "Change seat",
    done: {
      asked: "Your sponsor has been asked",
      billed: "The upgrade is billed. An admin makes the change once it is paid",
      scheduled: "The seat changes at renewal",
      undone: "The seat stays as it is",
    },
  },
  plan: {
    title: (name: string) => `How ${name}'s seat is paid`,
    description:
      "Changing the seat or who pays starts this over. Money for months that are not used goes back once an operator approves it.",
    legend: "Pay",
    eachMonth: "Each month",
    eachMonthDetail: (cents: number) => `${formatCents(cents)} before each renewal`,
    months: (months: number) => `${months} months ahead`,
    monthsDetail: (cents: number) =>
      `${formatCents(cents)} now, with no discount. The seat cannot get smaller until it ends`,
    donation: "Monthly donation",
    donationDetail: (cents: number) =>
      `${formatCents(cents)} a month from your own card, through HCB. You start it on the next step`,
    submit: "Save",
    pay: (cents: number) => `Pay ${formatCents(cents)}`,
    done: (how: string | number) =>
      typeof how === "number"
        ? `The bill for ${how} months is ready`
        : how === "donation"
          ? "Saved. Now start the donation from your overview"
          : "Saved. If you started a monthly donation, stop it in HCB too",
  },
  purpose: {
    title: (name: string) => `What ${name} uses Claude for`,
    submit: "Save",
    done: "Saved the purpose",
  },
  payer: {
    title: (name: string) => `Who pays for ${name}`,
    description: "Bills that are not paid yet move to the new payer.",
    sponsor: (name: string) => `${name}, the sponsor`,
    member: (name: string) => `${name}, for themselves`,
    source: "HCB organization",
    usual: "The payer's usual one",
    submit: "Save",
    done: "Saved who pays",
  },
  move: {
    title: (name: string) => `Move ${name}`,
    description: "The other team's sponsor has to accept.",
    descriptionNow: "This happens right away, because you are an operator.",
    team: "New team",
    choose: "Choose a team",
    submit: "Move",
    done: { asked: "The other sponsor has been asked", done: "Moved" },
  },
  suspend: {
    title: (name: string) => `Suspend ${name}?`,
    description:
      "They lose their Claude seat but stay on the team. Unpaid bills are canceled, and this month is not refunded.",
    submit: "Suspend",
    done: "Suspended. An admin takes the seat away in Claude",
  },
  remove: {
    title: (name: string) => `Remove ${name}?`,
    description:
      "They lose their Claude seat and leave the team. Unpaid bills are canceled, and this month is not refunded.",
    confirm: (name: string) => `Type "${name}" to confirm`,
    submit: "Remove",
    done: "Removed. An admin takes the seat away in Claude",
  },
  teamPage: {
    section: "People",
    tabs: { members: "Members", transfers: "Transfers" },
    summary: (n: number, cents: number) => `${seats(n)}, ${formatCents(cents)} a month`,
    requests: "Waiting for you",
    wants: (name: string, seat: string) => `${name} wants ${seat}`,
    wantsDetail: (cents: number) => `${now(cents)} to pay today if you accept`,
    selfPays: "Pays for themselves",
    empty: { title: "Nobody is on your team yet", description: "Add someone to give them a seat." },
    noTransfers: {
      title: "No transfers",
      description: "Moves to or from your team wait here until both sponsors accept.",
    },
  },
  transfer: {
    route: (from: string, to: string) => `${from} to ${to}`,
    waitingOn: (team: string) => `Waiting for ${team}`,
  },
  billingPage: {
    section: "Payments",
    tabs: { bills: "Bills", sources: "Funding sources" },
    sent: (day: string) => `Sent ${formatDay(day)}`,
    noBills: { title: "No bills", description: "Bills you pay for show here." },
    noSources: {
      none: {
        title: "HCB is not connected",
        description: "Connect it to pay from an HCB organization, or pay each bill by card.",
      },
      broken: {
        title: "No HCB organizations",
        description: "Connect HCB again, then add one to pay from.",
      },
      connected: {
        title: "No HCB organizations yet",
        description: "Add one to pay your bills from it.",
      },
    },
    payByCard: "Pay by card",
    rank: { first: "Charged first", backup: "Backup", none: "Only where you pick it" },
    autopayOff: "Autopay is off",
    used: (cents: number, cap: number | null) =>
      cap === null
        ? `${formatCents(cents)} this month`
        : `${formatCents(cents)} of ${formatCents(cap)} this month`,
    edit: "Edit",
    editName: (name: string) => `Edit ${name}`,
    use: "When it is charged",
    autopay: "Autopay",
    autopayHint: "Renewals are charged without asking you.",
    cap: "Monthly limit in dollars",
    capHint: "Leave it empty for no limit. A bill over the limit is not charged at all.",
    capBad: "Enter an amount such as 200 or 12.50.",
    submit: "Save",
    done: "Saved",
  },
  hcb: {
    connect: "Connect HCB",
    reconnect: "Connect HCB again",
    broken: {
      title: "HCB signed you out",
      description: "Nothing can be charged until you connect it again.",
    },
    denied: { title: "HCB is not connected", description: "You canceled before it was done." },
    failed: { title: "Could not connect HCB", description: "Nothing was changed. Try again." },
    add: {
      button: "Add organization",
      title: "Add an HCB organization",
      description:
        "The first one you add is charged for every seat you pay for. A second one is the backup.",
      legend: "Your organizations",
      none: "There is nothing left to add. You have to be on an organization's team in HCB.",
      submit: "Add",
      done: (name: string) => `Added ${name}`,
    },
    disconnect: {
      title: "Disconnect HCB?",
      description:
        "Your bills are no longer charged automatically. You can pay them by card, or connect again.",
      submit: "Disconnect",
      done: "HCB is disconnected",
    },
  },
  pretendHcb: {
    authorize: {
      title: "Pretend HCB",
      description:
        "This is not the real HCB. Allowing this gives Monet two made-up organizations to practice with.",
    },
    allow: "Allow",
    donate: {
      title: "Pretend HCB donation",
      description: "This is not the real HCB. No money moves, and no card is needed.",
    },
    name: "Name",
    message: "Message",
    amount: "Amount",
    each: (amount: string, monthly: boolean) => (monthly ? `${amount} a month` : amount),
    submit: "Donate",
    donated: "Donated",
    thanks: "Done. Monet counts it within an hour. You can close this page.",
  },
  setupLink: {
    menu: "Make setup link",
    title: (name: string) => `Setup link for ${name}`,
    description:
      "Send this to them only. Whoever opens it and signs in gets this seat in Monet. It works once, for 14 days, and replaces any earlier link.",
    submit: "Make link",
    done: "Done",
  },
  link: {
    title: "Already have a Claude seat?",
    detail: "It may be on another email than your Hack Club account. Tell Monet which one.",
    button: "Link my Claude email",
    waiting: "Waiting for someone to confirm your email",
    waitingDetail: (email: string) =>
      `You said ${email} is yours. Your seat shows here once a sponsor or an admin agrees.`,
    declinedDetail: (email: string) =>
      `${email} was not confirmed. Check the spelling, or ask your sponsor.`,
    change: "Use another email",
    sent: "Sent. Someone will confirm it is yours",
    form: {
      title: "Link your Claude email",
      description: "Your sponsor or an admin confirms it is yours. Nothing changes in Claude.",
      hint: "The email you sign in to Claude with.",
      submit: "Send",
    },
    section: "Emails to confirm",
    emails: (login: string | null, claude: string) =>
      `Signs in with ${login ?? "an unknown email"}, and says ${claude} is theirs`,
    states: {
      ready: (holder: string, team: string) => `That is the seat for ${holder} on ${team}`,
      no_team: () => "That seat is not on a team yet",
      taken: (holder: string) => `That seat already belongs to ${holder}`,
      none: () => "Nobody has a seat with that email",
    } as Record<"ready" | "no_team" | "taken" | "none", (holder: string, team: string) => string>,
    yours: "Someone else has to confirm this",
    pick: {
      title: (name: string) => `Pick a team for ${name}`,
      description: "They keep their seat and are billed from the next renewal.",
      own: "Their own team",
    },
  },
  join: {
    title: (name: string) => `Is this seat yours, ${name}?`,
    description: (email: string, team: string, viewer: string) =>
      `It is the Claude seat for ${email} on ${team}. It will belong to you, ${viewer}, in Monet.`,
    submit: "Yes, this is mine",
    done: "This seat is yours now",
    bad: {
      title: "This link does not work",
      description: "It was used already, or is too old. Ask your sponsor for a new one.",
    },
    yours: {
      title: (name: string) => `This link is for ${name}`,
      description: "You sponsor this seat, so send them the link instead of opening it yourself.",
    },
  },
  mcpPage: {
    section: "Connections",
    tabs: { servers: "Servers", connect: "Connect this app" },
    request: "Request server",
    keptBy: (owner: string) => `Looked after by ${owner}`,
    noServers: {
      title: "No servers listed yet",
      description: "Servers show here once an owner approves them.",
    },
    yours: "Your requests",
    asked: (day: string) => `Asked ${formatDay(day)}`,
    status: { waiting: "Waiting for an owner", declined: "Declined", approved: "Approved" },
    connect: {
      title: "Ask Claude about your seat",
      description:
        "Claude can look up your seat and bills, and get changes ready for you to confirm here.",
      address: "Server address",
      where: "In Claude, open Settings, then Connectors, and add a custom connector.",
      command: "Claude Code",
      apps: "Connected apps",
      canWrite: "Can ask for changes",
      readOnly: "Can only look",
      disconnect: "Disconnect",
      disconnected: "Disconnected. It can no longer use Monet",
    },
    form: {
      title: "Request a server for everyone",
      description: "An owner reviews it before it is added in Claude.",
      name: "Name",
      url: "Server address",
      owner: "Who looks after it",
      auth: "How people sign in",
      auths: { oauth: "OAuth", key: "A key", none: "No sign-in" },
      repo: "Source code",
      data: "What data it can reach",
      submit: "Send request",
      done: "Sent. An owner will review it",
    },
    waiting: "Waiting",
    answered: "Answered",
    by: (name: string, day: string) => `Asked by ${name} on ${formatDay(day)}`,
    reviewedBy: (status: string, name: string) => `${status} by ${name}`,
    duplicate: (name: string) => `Looks like ${name}, which is already here`,
    approve: "Approve",
    approved: "Approved. Now add it in Claude, under Organization settings, Connectors",
    ownersOnly: "Only an owner can approve.",
    noRequests: { title: "No requests", description: "Servers people ask for wait here." },
  },
  apps: {
    unnamed: "An app without a name",
    signIn: {
      title: "Sign in to connect an app",
      description: "An app wants to use Monet as you. Sign in to see what it asks for.",
    },
    consent: {
      title: (app: string) => `Let ${app} use Monet?`,
      description: (viewer: string) => `It will act as you, ${viewer}, and can never do more.`,
      unverified: (host: string) =>
        `The app chose its own name. You will go back to ${host}. Only continue if you started this.`,
      allow: "Allow",
      deny: "Cancel",
      failed: "This took too long. Start again from the app.",
      scopes: {
        openid: { title: "Know who you are", detail: "Your Monet account." },
        "monet:read": {
          title: "See what you can see",
          detail: "Seats, bills, teams and requests.",
        },
        "monet:write": {
          title: "Ask for changes",
          detail: "Anything about money, seats or teams still waits for you to confirm it here.",
        },
        offline_access: { title: "Stay connected", detail: "Until you do not use it for 30 days." },
      },
    },
    bad: {
      title: "This app could not be found",
      description: "The link is not complete, or the app is gone. Start again from the app.",
    },
    confirm: {
      title: "Confirm this change",
      description: (app: string) => `${app} asked for this as you. Nothing has happened yet.`,
      submit: "Confirm",
      decline: "Do not do this",
      done: "Done",
      declined: "Nothing was changed",
      gone: {
        title: "Nothing to confirm",
        description: "This was already answered, is too old, or is not yours.",
      },
    },
    tools: {
      signInAgain: (url: string) =>
        `Monet has to check who this is again. Ask the person to sign in at ${url}, then try again.`,
      onWebsite: (url: string) =>
        `Nothing has happened yet. Only the person can confirm this, by opening ${url} within an hour. Show them the summary and the link.`,
      inChat: (id: string) =>
        `Nothing has happened yet. Show the person the summary. Only if they agree, call confirm_change with changeId ${id}.`,
      notInChat: (url: string) => `This can only be confirmed by the person, at ${url}`,
    },
    /** What a change will do, one line each. People confirm exactly these words. */
    changes: {
      askSeat: (who: string, seat: string, sponsor: string) => [
        `Ask ${sponsor} for a ${seat} seat for ${who}`,
        "Nothing is billed unless they accept.",
      ],
      upgrade: (who: string, seat: string) => `Move ${who} to a ${seat} seat`,
      pays: (payer: string, now: string, monthly: string) =>
        `${payer} is billed ${now} now, then ${monthly} each month`,
      downgrade: (who: string, seat: string, day: string) =>
        `Move ${who} to a ${seat} seat at the renewal on ${formatDay(day)}`,
      keep: (who: string, seat: string) => `Drop the waiting change and keep ${who} on ${seat}`,
      add: (who: string, email: string, team: string, seat: string) =>
        `Add ${who} (${email}) to ${team} with a ${seat} seat`,
      purpose: (purpose: string) => `They will use Claude for: ${purpose}`,
      alreadyIn: (seat: string) => `They already have a ${seat} seat in Claude`,
      paysLater: (payer: string, monthly: string) =>
        `${payer} pays ${monthly} each month, from the next renewal`,
      move: (who: string, from: string, to: string) => `Move ${who} from ${from} to ${to}`,
      askMove: (who: string, from: string, to: string) =>
        `Ask to move ${who} from ${from} to ${to}. The other sponsor has to accept`,
      payer: (payer: string, who: string) => `${payer} pays for ${who} from now on`,
      source: (label: string) => `Charged to ${label} in HCB`,
      server: (name: string, url: string) => [
        `Ask for ${name} (${url}) to be added for everyone`,
        "An owner reviews it first.",
      ],
      task: (who: string, email: string, change: string) => [
        `Mark as done in Claude: ${who} (${email}), ${change}`,
        "The next member list checks it.",
      ],
      taskKinds: {
        invite: (seat: string) => `invited with a ${seat} seat`,
        change_seat: (seat: string) => `moved to a ${seat} seat`,
        suspend: () => "seat taken away",
        remove: () => "removed",
      },
    },
  },
  profile: {
    open: (name: string) => `Open ${name}`,
    seat: "Seat",
    noSeat: "No seat",
    aMonth: "a month",
    payer: "Paid by",
    purpose: "Uses Claude for",
    team: "Team",
    plan: "Billing",
    rename: "Rename",
    link: "Get a setup link to send them",
    from: (label: string) => `from ${label}`,
    sponsoredBy: (name: string) => `, sponsored by ${name}`,
    bills: "Recent bills",
    failed: "Could not load the rest. Close this and try again.",
  },
  rename: {
    title: (name: string) => `Rename ${name}`,
    description: "Once they set up Monet, their name comes from their Hack Club account.",
    submit: "Save",
    done: "Saved the name",
  },
  activityPage: {
    empty: { title: "Nothing has happened yet", description: "Changes and messages show here." },
    someone: "Monet",
    notSent: "Dry run, not sent",
    changes: {
      "member.add": (who: string, about: string) => `${who} added ${about}`,
      "member.suspend": (who: string, about: string) => `${who} suspended ${about}`,
      "member.remove": (who: string, about: string) => `${who} removed ${about}`,
      "member.payer": (who: string, about: string) => `${who} changed who pays for ${about}`,
      "member.adopt": (who: string, about: string) =>
        `${who} put ${about}, who already had a seat, on a team`,
      "member.purpose": (who: string, about: string) =>
        `${who} changed what ${about} uses Claude for`,
      "member.rename": (who: string, about: string) => `${who} renamed ${about}`,
      "team.rename": () => "Someone renamed a team in Airtable",
      "task.done": (who: string, about: string) => `${who} made the change for ${about} in Claude`,
      "task.reopen": (_who: string, about: string) =>
        `The change for ${about} went back to the queue, because Claude does not show it`,
      "task.add": (who: string, about: string) => `${who} asked an admin to fix ${about} in Claude`,
      "teams.import": (who: string) => `${who} imported teams from a file`,
      "trial.paid": (who: string, about: string) =>
        `${who} marked the bill for ${about} as paid to the current bot`,
      "list.import": (who: string) => `${who} imported Claude's member list`,
      "member.move": (who: string, about: string) => `${who} moved ${about} to another team`,
      "member.remind": (who: string, about: string) => `${who} sent a reminder about ${about}`,
      "move.ask": (who: string, about: string) => `${who} asked to move ${about}`,
      "move.decline": (who: string, about: string) => `${who} declined to move ${about}`,
      "seat.change": (who: string, about: string) => `${who} changed the seat for ${about}`,
      "seat.renew": (_who: string, about: string) => `${about} moved to a smaller seat at renewal`,
      "billing.daily": (who: string) => `${who} ran the daily billing`,
      "seat.ask": (who: string) => `${who} asked for a different seat`,
      "seat.accepted": (who: string, about: string) => `${who} accepted the seat ${about} wanted`,
      "seat.declined": (who: string, about: string) => `${who} declined the seat ${about} wanted`,
      "bill.override": (who: string, about: string) =>
        `${who} let ${about} start before the bill was paid`,
      "plan.change": (who: string, about: string) => `${who} changed how ${about} is paid for`,
      "donation.count": (_who: string, about: string) => `A donation paid for ${about}`,
      "donation.close": (who: string) => `${who} dealt with a donation that fit no bill`,
      "hcb.connect": (who: string) => `${who} connected HCB`,
      "hcb.disconnect": (who: string) => `${who} disconnected HCB`,
      "hcb.lost": () => "HCB signed someone out, so they have to connect again",
      "source.add": (who: string) => `${who} added a funding source`,
      "invoice.set": (who: string) => `${who} entered Claude's invoice`,
      "seat.link": (who: string, about: string) => `${who} made a setup link for ${about}`,
      "seat.claim": (who: string) => `${who} set up Monet with a setup link`,
      "seat.match": (who: string) => `${who} was matched to their seat by email`,
      "link.ask": (who: string) => `${who} asked to link a Claude email`,
      "link.accepted": (who: string, about: string) =>
        `${who} confirmed the Claude email of ${about}`,
      "link.declined": (who: string) => `${who} did not confirm a Claude email`,
      "refund.approve": (who: string) => `${who} approved a refund`,
      "prices.change": (who: string) => `${who} changed the seat prices`,
      "source.change": (who: string) => `${who} changed a funding source`,
      "mcp.ask": (who: string, about: string) => `${who} requested ${about}`,
      "mcp.approved": (who: string, about: string) => `${who} approved ${about}`,
      "mcp.declined": (who: string, about: string) => `${who} declined ${about}`,
    } as Record<string, (who: string, about: string) => string>,
    messages: {
      bill: "a bill",
      reminder: "a reminder to pay",
      renewal: "the renewal bill",
      charge_failed: "a charge that failed",
      charge_held: "a bill that cannot be charged",
      final_notice: "a final notice",
      suspended: "a seat that was suspended",
      team_move: "a team move to accept",
      seat_request: "a seat request to answer",
      link_request: "a Claude email to confirm",
      link_request_admin: "a Claude email to confirm",
      link_accepted: "their Claude email was confirmed",
      link_declined: "their Claude email was not confirmed",
      mcp_approved: "their server was approved",
      mcp_declined: "their server was declined",
      hcb_signed_out: "HCB signed them out",
      queue_waiting: "seat changes that are waiting",
      donations_unread: "donations Monet cannot see",
    } as Record<string, string>,
    message: (to: string, about: string) => `Slack message to ${to}: ${about}`,
  },
  queuePage: {
    section: "To do",
    tabs: {
      seats: "Seat changes",
      mismatches: "Mismatches",
      transfers: "Transfers",
      refunds: "Refunds",
      links: "Emails",
    },
    detail: (listOn: string | null, toCheck: number) => {
      const list = listOn
        ? `Last member list from ${formatDay(listOn)}.`
        : "No member list imported yet.";
      if (toCheck === 0) return list;
      return `${list} The next one checks ${toCheck} finished ${toCheck === 1 ? "change" : "changes"}.`;
    },
    done: "Done",
    marked: "Marked as done. The next member list checks it",
    reopened: "Claude does not show this",
    task: {
      invite: (to: string | null) => `Invite with ${to}`,
      change_seat: (to: string | null, from: string | null) =>
        from ? `Change ${from} to ${to}` : `Give ${to}, they have no seat now`,
      suspend: () => "Set to No seat assigned",
      remove: () => "Remove from the team",
    } as Record<string, (to: string | null, from: string | null) => string>,
    age: (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day" : `${days} days`),
    notPaid: "Not paid yet",
    startEarly: "Start early",
    startedEarly: "Added to the queue. The bill still has to be paid",
    none: { title: "The queue is empty", description: "Paid seat changes wait here for an admin." },
    noTransfers: { title: "No transfers", description: "Team moves waiting for a sponsor." },
    noLinks: {
      title: "No emails to confirm",
      description: "People whose Claude email differs from their Hack Club one wait here.",
    },
    noRefunds: { title: "No refunds", description: "Money to give back waits here for approval." },
    refund: (to: string, code: string) => `${to}, for ${code}`,
    reasons: {
      not_renewing: "Left before renewal",
      smaller_seat: "Moved to a smaller seat",
      never_delivered: "Paid for, but never happened",
    },
    approve: "Approve",
    byHand: "Paid by card, so refund it in HCB yourself",
    markRefunded: "Mark as refunded",
    refundedByHand: "Marked as refunded",
    refused: "HCB turned it down",
    donations: {
      title: "Donations that fit no bill",
      name: "Donation without a bill",
      detail: (day: string) => `Came in on ${formatDay(day)}. Refund it in HCB, or ask who sent it`,
      close: "Dealt with",
      closed: "Taken off the list",
    },
    approved: "Approved. Nothing is sent during the dry run",
    yours: "Someone else has to approve this",
  },
  memberList: {
    button: "Import member list",
    title: "Import member list",
    description:
      'In Claude, open Organization settings, Members, and press "Export CSV". Monet checks finished changes against that file.',
    choose: "Choose file",
    another: "Choose another file",
    refused: "This file cannot be imported",
    people: (people: number, standard: number, premium: number, none: number) =>
      `${people} ${people === 1 ? "person" : "people"}: ${standard} Standard, ${premium} Premium, ${none} without a seat.`,
    saved: (day: string) => `Exported ${day}`,
    verified: (n: number) => `Confirms ${n} finished ${n === 1 ? "change" : "changes"}`,
    joined: (n: number) => `${n} invited ${n === 1 ? "person has" : "people have"} joined`,
    reopened: (n: number) =>
      `${n} finished ${n === 1 ? "change goes" : "changes go"} back to the queue, because Claude does not show ${n === 1 ? "it" : "them"}`,
    unknown: (n: number) =>
      `${n} ${n === 1 ? "person has" : "people have"} a seat but ${n === 1 ? "is" : "are"} not on a team in Monet`,
    submit: "Import",
    done: "Member list imported",
    errors: {
      value: (line: number, column: string) =>
        `Line ${line} has something in ${column} that Monet does not know. Claude may have changed its export.`,
      twice: (line: number) => `Line ${line} repeats an email from an earlier line.`,
    },
  },
  csv: {
    columns: (names: string) => `These columns are missing: ${names}.`,
    cutOff: "It ends in the middle of a value, so part of it is missing. Save it again.",
    empty: "It has no rows.",
    row: (line: number) => `Line ${line} has the wrong number of columns.`,
  },
  trial: {
    warning: "This is a trial, so change nothing in Claude",
    warningDetail:
      "This list shows what Monet would ask for. The current billing bot still decides who has a seat.",
  },
  teamsFile: {
    button: "Import teams",
    title: "Import teams",
    description:
      "Say in one file who sponsors and who pays for each person. Download the list, fill it in, and choose it here.",
    download: "Download list",
    choose: "Choose file",
    another: "Choose another file",
    refused: "This file cannot be imported",
    submit: "Import",
    done: "Teams imported",
    added: (n: number) => `Puts ${n} ${n === 1 ? "person" : "people"} on a team`,
    changed: (n: number) =>
      `Changes the team, payer or purpose of ${n} ${n === 1 ? "person" : "people"}`,
    teams: (n: number) => `Makes ${n} new ${n === 1 ? "team" : "teams"}`,
    same: (n: number) => `${n} ${n === 1 ? "is" : "are"} already as the file says`,
    blank: (n: number) => `Skips ${n} without a sponsor`,
    noSeat: "Skipped, because they have no seat:",
    noSponsor:
      "Skipped, because Monet does not know their sponsor. The sponsor has to sign in once:",
    value: (line: number, column: string, allowed: string) =>
      `Line ${line} needs ${allowed} in ${column}.`,
    email: "an email",
    payer: "Sponsor or Member",
    twice: (line: number) => `Line ${line} repeats an email from an earlier line.`,
    long: (line: number, column: string) => `Line ${line} has too much text in ${column}.`,
  },
  ledger: {
    tab: "Ledger check",
    title: "Compare with the current bot",
    description:
      "Choose both exports to see where Monet and the current bot disagree about this renewal. Nothing in either of them changes.",
    payments: "Bot's payments",
    paymentsHint: 'The Payments table from the bot\'s Airtable base, with "Download CSV".',
    money: "HCB ledger",
    moneyHint: "The clearinghouse's transactions for the same month, exported from HCB as CSV.",
    choose: "Choose file",
    compare: "Compare",
    refused: "These files cannot be compared",
    value: (line: number, column: string) =>
      `Line ${line} has something else than expected in ${column}.`,
    noMonth: (month: string) => `The bot's payments have nothing for ${month}.`,
    totals: {
      monet: "Monet billed",
      paid: "Of that, paid to the bot",
      ledger: "Came in on HCB",
    },
    agree: (n: number) =>
      `${n} of the people Monet billed ${n === 1 ? "has" : "have"} paid the bot`,
    differences: "Differences",
    noDifferences: { title: "No differences", description: "Monet, the bot and HCB agree." },
    kinds: {
      not_paid: "Monet billed them, but the bot has no payment yet",
      no_record: "Monet billed them, but the bot did not",
      no_bill: "The bot billed them, but Monet did not",
      not_in_ledger: "The bot counts this as paid, but HCB shows no transfer of this amount",
      unexplained: "Came in on HCB, but fits no payment the bot knows",
    },
    mark: (n: number) => `Mark ${n} as paid`,
    markDetail:
      "Without this, Monet would list everyone as unpaid. It moves no money, and is only for the trial.",
    marked: (n: number) => `Marked ${n} ${n === 1 ? "bill" : "bills"} as paid`,
  },
  mismatches: {
    noSeat: "no seat",
    different: "Different in Claude",
    kinds: {
      missing: (want: string) => `Should have ${want}, but is not in Claude`,
      wrong_seat: (want: string, has: string) => `Should have ${want}, but has ${has}`,
      still_there: (_want: string, has: string) => `Should have no seat, but has ${has}`,
      not_paid: (_want: string, has: string) => `Has ${has}, but has not paid yet`,
    },
    fix: "Add to queue",
    fixed: "Added to the queue",
    unknown: "Not on a team",
    unknownDetail:
      "They have a seat in Claude, but nobody pays for it here. Sponsors can also add them to their own team.",
    pick: (name: string) => `Pick ${name}`,
    adopt: (n: number) => (n === 0 ? "Put on a team" : `Put ${n} on a team`),
    adoptDetail:
      "They keep their seat and are billed from the next renewal. Their sponsor is asked what they use Claude for.",
    adopted: (n: number) => `Put ${n} ${n === 1 ? "person" : "people"} on the team`,
    submit: "Put on team",
    noList: {
      title: "No member list yet",
      description: "Import the member list from Claude to see where it differs from Monet.",
    },
    none: { title: "Everything matches", description: "Claude and Monet agree about every seat." },
  },
  membersPage: {
    search: "Search name, email, team, sponsor or purpose",
    columns: {
      member: "Member",
      team: "Team",
      purpose: "Purpose",
      seat: "Seat",
      payer: "Paid by",
      owed: "Owed",
    },
    noMatch: {
      title: "Nobody matches",
      description: "Try part of a name, email, team, sponsor or purpose.",
    },
    sponsoredBy: (name: string) => `Sponsored by ${name}`,
    ownSeat: "Their own team",
    empty: { title: "Nobody has a seat yet", description: "Add the first person." },
  },
  adminPage: {
    title: (free: number) => (free === 1 ? "1 seat is free." : `${free} seats are free.`),
    detail: (day: string) => `Claude renews on ${formatLongDay(day)}.`,
    low: "Few seats are left",
    lowDetail: "Cut unused seats, or new people cannot be added.",
    seats: "Seats",
    freeShare: (free: number, limit: number) => `${Math.round((free / limit) * 100)}% free`,
    used: (limit: number) => `of ${limit} used or promised`,
    kinds: {
      standard: "Standard",
      premium: "Premium",
      waiting: "On the way in or out",
      free: "Free",
    },
    work: "Waiting for an admin",
    tasks: "Seat changes",
    oldest: (days: number) =>
      days === 0 ? "Oldest from today" : `Oldest waiting ${days} ${days === 1 ? "day" : "days"}`,
    mismatches: "Mismatches",
    moves: "Transfers",
    links: "Emails to confirm",
    refunds: "Refunds to approve",
    mcp: "MCP requests",
    clear: "Nothing waiting",
    money: (day: string) => `Renewal on ${formatLongDay(day)}`,
    due: "Still due",
    failed: "Failed charges",
    collected: "Collected",
    invoice: "Claude's invoice",
    noInvoice: "Not entered",
    enterInvoice: {
      button: "Enter invoice",
      title: "Claude's invoice",
      description:
        "What Claude charged for this renewal. Monet compares it with what it collected.",
      amount: "Amount in dollars",
      submit: "Save",
      done: "Saved the invoice",
    },
    gap: "Difference",
    teams: "Teams",
    team: (sponsor: string, members: number) =>
      `${sponsor}, ${members} ${members === 1 ? "person" : "people"}`,
    unpaid: (n: number) => `${n} not paid`,
    noTeams: { title: "No teams yet", description: "A team starts when a sponsor adds someone." },
    later: "Usage and seats to cut are not here yet. The member list does not say who uses Claude.",
  },
  statement: {
    due: (cents: number, day: string) => `${formatCents(cents)} is due on ${formatLongDay(day)}.`,
    late: (cents: number) => `${formatCents(cents)} still has to be paid.`,
    lateDetail: (day: string) =>
      `Seats that are not paid for are suspended on ${formatLongDay(day)}.`,
    nothing: "You have nothing to pay right now.",
    covered: (seat: string, name: string) => `${name} pays for your ${seat} seat.`,
    renews: (day: string) => `Claude renews on ${formatLongDay(day)}.`,
    noSource: "HCB donation link",
    covers: (n: number, sources: number, renews: string) =>
      `For ${seats(n)}${sources === 0 ? "" : `, from ${sources} HCB ${sources === 1 ? "organization" : "organizations"}`}. Claude renews on ${formatLongDay(renews)}.`,
    next: "Your next bill",
    total: "Total",
    notOnBill: (n: number) =>
      n === 1 ? "1 person pays for their own seat" : `${n} people pay for their own seats`,
    alreadyPaid: (n: number) =>
      n === 1
        ? "1 person has paid for their own seat"
        : `${n} people have paid for their own seats`,
    waiting: "Waiting for payment",
    notPaid: (name: string) => `${name} has not paid yet`,
    chargedOn: (seat: string, day: string) => `${seat}, charged on ${formatDay(day)}`,
    tryingAgain: (seat: string, day: string) => `${seat}, late since ${formatDay(day)}`,
    suspendedOn: (seat: string, day: string) => `${seat}, suspended on ${formatDay(day)}`,
    remind: "Remind",
    reminded: "Reminder added. Nothing is sent during the dry run",
    remindName: (name: string) => `Remind ${name}`,
    schedule: "Before renewal",
    ifUnpaid: "If a charge fails",
  },
  steps: {
    created: { name: "Bill sent", note: "" },
    primary: { name: "Charge", note: "" },
    retry: { name: "Second try", note: "Only if the first charge failed" },
    backup: { name: "Backup charged", note: "Only if your primary source failed" },
    notice: { name: "Final notice", note: "Only if the bill is still unpaid" },
    grace: {
      name: "Grace period starts",
      note: "Pay before renewal to keep your seats. After that they are suspended",
    },
    renewal: { name: "Renewal", note: "" },
  } satisfies Record<StepId, { name: string; note: string }>,
  /** What the bot says. Each one links to the page where it can be dealt with. */
  slack: {
    bill: (m) => ({
      text: `Your bill ${m.code} for Claude is ${formatCents(m.cents ?? 0)}.`,
      path: "/billing",
    }),
    renewal: (m) => ({
      text: `Your Claude renewal is ${formatCents(m.cents ?? 0)}. It is charged in a few days if autopay is on.`,
      path: "/",
    }),
    reminder: (m) => ({
      text: `Your sponsor is reminding you to pay ${formatCents(m.cents ?? 0)} for your Claude seat.`,
      path: "/billing",
    }),
    charge_failed: (m) => ({
      text: `HCB did not accept a charge of ${formatCents(m.cents ?? 0)} for Claude (${m.code}).`,
      path: "/billing",
    }),
    charge_held: (m) => ({
      text: `Monet cannot charge ${formatCents(m.cents ?? 0)} for Claude (${m.code}). See what is stopping it.`,
      path: "/billing",
    }),
    final_notice: (m) => ({
      text: `Final notice: ${formatCents(m.cents ?? 0)} for Claude is still unpaid. Seats that are not paid for are suspended at renewal.`,
      path: "/billing",
    }),
    suspended: (m) => ({
      text: `A Claude seat was suspended because ${formatCents(m.cents ?? 0)} was not paid (${m.code}).`,
      path: "/billing",
    }),
    team_move: () => ({
      text: "A sponsor wants to move someone between your teams.",
      path: "/team",
    }),
    seat_request: () => ({
      text: "Someone on your team is asking for a different Claude seat.",
      path: "/team",
    }),
    link_request: () => ({
      text: "Someone says a Claude seat on your team is theirs. Check that it is.",
      path: "/team",
    }),
    link_request_admin: () => ({
      text: "Someone says a Claude email is theirs. Check that it is.",
      path: "/admin/queue",
    }),
    link_accepted: () => ({
      text: "Your Claude email was confirmed, so your seat is in Monet now.",
      path: "/",
    }),
    link_declined: () => ({
      text: "Your Claude email was not confirmed. Check the spelling, or ask your sponsor.",
      path: "/",
    }),
    mcp_approved: (m) => ({ text: `${m.name} was approved.`, path: "/mcp-servers" }),
    mcp_declined: (m) => ({ text: `${m.name} was declined.`, path: "/mcp-servers" }),
    hcb_signed_out: () => ({
      text: "HCB signed you out of Monet, so your bills cannot be charged. Connect it again.",
      path: "/billing",
    }),
    queue_waiting: (m) => ({
      text:
        m.count === 1
          ? "A seat change has waited for more than a day."
          : `${m.count} seat changes have waited for more than a day.`,
      path: "/admin/queue",
    }),
    donations_unread: () => ({
      text: "Monet cannot see who donated for their seat. Someone on the team of the organization that collects the money has to connect HCB.",
      path: "/billing",
    }),
  } satisfies Record<string, (message: Message) => { text: string; path: string }>,
};

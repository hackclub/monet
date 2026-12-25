// Every word the interface shows lives here. This is placeholder text: a person rewrites it before launch.
import { formatCents, formatDay, formatLongDay } from "./format";
import type { StepId } from "./billing/calendar";
import type { PageName } from "./pages";

const seats = (n: number) => `${n} ${n === 1 ? "seat" : "seats"}`;

export const copy = {
  app: { name: "Monet", description: "Claude seats and bills for Hack Club HQ teams" },
  nav: { label: "Main", team: "Your team", organization: "Hack Club", admin: "Admin" },
  pages: {
    overview: { title: "Overview" },
    team: { title: "Team", empty: "The people whose Claude seats you look after." },
    billing: { title: "Billing", empty: "Your bills, and the HCB organizations that pay them." },
    mcpServers: { title: "MCP servers", empty: "The servers everyone at Hack Club HQ can use." },
    activity: { title: "Activity", empty: "What was sent or changed, and who did it." },
    adminOverview: {
      title: "Admin overview",
      empty: "Seats, money and problems across every team.",
    },
    queue: { title: "Queue", empty: "Seat changes waiting for an admin." },
    members: { title: "Members", empty: "Everyone with a seat, across every team." },
    mcpRequests: { title: "MCP requests", empty: "Servers people want for everyone." },
  } satisfies Record<PageName, { title: string; empty?: string }>,
  team: { defaultName: (name: string) => `${name}'s team` },
  errors: {
    noFreeSeats: "All 150 seats are taken. Remove someone, or wait for an admin to free a seat.",
    alreadyHasSeat: "That email already has a seat, or is waiting for one.",
    onAnotherTeam: "That person is on another team. Ask to move them instead.",
    stillLeaving: "An admin is still taking away this person's old seat. Try again after that.",
    noSuchMember: "That member does not exist.",
    noSuchTeam: "That team does not exist.",
    noSuchRequest: "That request does not exist.",
    noSuchBill: "That bill does not exist.",
    noSuchRefund: "That refund does not exist.",
    noActiveSeat: "This person does not have a seat to change.",
    sameSeat: "They already have that seat.",
    sameTeam: "They are already on that team.",
    alreadyAsked: "That has already been asked for.",
    alreadyAnswered: "Someone has already dealt with this.",
    alreadyMoved: "They have moved to another team since this was asked.",
    upgradeBeingPaid: "An upgrade is being paid for right now. Try again once it finishes.",
    otherSponsorMustAccept: "The other sponsor has to accept this.",
    notTheirSource: "That HCB organization belongs to someone else.",
    ownRefund: "Someone else has to approve a refund that goes to you.",
  },
  topbar: {
    sample: "Sample data",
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
  role: { member: "Member", sponsor: "Sponsor", operator: "Operator", owner: "Owner" },
  notBuilt: {
    title: "Not built yet",
    description: "Monet is still being made. This part comes in a later step.",
  },
  seat: { standard: "Standard", premium: "Premium" },
  status: { queued: "Waiting for an admin" },
  billKind: { renewal: "Renewal", upgrade: "Upgrade" },
  overview: {
    addMember: "Add member",
    you: "you",
    recentBills: "Recent bills",
    bill: (kind: string, detail: string) => `${kind}, ${detail}`,
    paidOn: (day: string) => `Paid ${formatDay(day)}`,
    yourSeat: "Your seat",
    perMonth: "a month",
    rowActions: (name: string) => `Actions for ${name}`,
    actions: {
      seat: "Change seat",
      payer: "Change who pays",
      suspend: "Suspend",
      remove: "Remove",
    },
  },
  statement: {
    due: (cents: number, day: string) => `${formatCents(cents)} is due on ${formatLongDay(day)}.`,
    covers: (n: number, sources: number, renews: string) =>
      `For ${seats(n)}, from ${sources} HCB ${sources === 1 ? "organization" : "organizations"}. Claude renews on ${formatLongDay(renews)}.`,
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
};

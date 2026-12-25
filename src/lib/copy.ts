// Every word the interface shows lives here. This is placeholder text: a person rewrites it before launch.
import { formatCents, formatLongDay } from "./format";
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
  status: { active: "Active", queued: "Waiting for an admin" },
  billKind: { renewal: "Renewal", upgrade: "Upgrade" },
  billStatus: { paid: "Paid" },
  sourceRole: { primary: "Primary", backup: "Backup", member: "One member" },
  overview: {
    addMember: "Add member",
    you: "You",
    recentBills: "Recent bills",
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
  table: {
    status: "Status",
    bill: "Bill",
    date: "Date",
    amount: "Amount",
  },
  statement: {
    due: (cents: number, day: string) => `${formatCents(cents)} is due on ${formatLongDay(day)}.`,
    covers: (n: number, sources: number, renews: string) =>
      `It pays for ${seats(n)} from ${sources} HCB ${sources === 1 ? "organization" : "organizations"}, so everyone stays on when Claude renews on ${formatLongDay(renews)}.`,
    next: "Your next bill",
    total: "Total",
    notOnBill: "On your team, not on your bill",
    schedule: "Before renewal",
  },
  steps: {
    created: { name: "Bill sent", note: "You get one Slack message with the total" },
    primary: { name: "First charge", note: "Taken from your primary source" },
    retry: { name: "Second try", note: "Only if the first charge failed" },
    backup: { name: "Backup charged", note: "Only if your primary source failed" },
    notice: { name: "Final notice", note: "Only if the bill is still unpaid" },
    suspend: { name: "Seats at risk", note: "Unpaid seats go to an admin" },
    renewal: { name: "Renewal", note: "Unpaid seats are suspended" },
  },
};

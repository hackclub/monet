// Made-up data in the usual shape of each page. Nobody sees it: skeletons are measured from it, so
// each one takes the same space as the page it stands in for. Typed, so it cannot fall behind.
import type {
  ActivityItem,
  AdminData,
  BillingData,
  McpRequestsData,
  McpServersData,
  MembersData,
  OverviewData,
  QueueData,
  TeamData,
} from "~/server/views/pages";
import type { BillView, CycleView, PriceView, SeatView } from "~/server/views/seats";

const DAY = "2026-01-10";
const RENEWS = "2026-01-26";
const ME = "me";

const times = <T>(count: number, make: (i: number) => T) =>
  Array.from({ length: count }, (_, i) => make(i));
const team = { id: "team", name: "Sample team", sponsorId: ME, sponsor: "Sample Sponsor" };

const seat = (i: number): SeatView => ({
  id: `seat${i}`,
  personId: i === 0 ? ME : `person${i}`,
  name: "Sample Person",
  email: "person@example.com",
  status: "active",
  seat: "standard",
  renewalSeat: null,
  upgradeTo: null,
  openPlan: null,
  paidUntil: null,
  donation: null,
  donationLink: null,
  linked: true,
  renews: true,
  team,
  purpose: "Building the event site",
  payer: { id: ME, name: "Sample Sponsor" },
  source: { id: "source", label: "Sample organization", override: false },
  owedCents: 2500,
  payment: "due",
  chargesOn: "2026-01-19",
  graceOn: "2026-01-21",
  suspendedOn: RENEWS,
});

const bill = (i: number): BillView => ({
  id: `bill${i}`,
  code: "CM-SAMPLE",
  kind: "renewal",
  seat: "standard",
  cents: 2500,
  status: "paid",
  hold: null,
  on: DAY,
  name: "Sample Person",
  payer: "Sample Sponsor",
  renewsOn: RENEWS,
});

const prices: PriceView = {
  monthly: { standard: 2500, premium: 12500 },
  renewsOn: RENEWS,
  daysLeft: 16,
  today: { standard: 1300, premium: 6500, upgrade: 5200 },
};

const cycle: CycleView = {
  renewsOn: RENEWS,
  chargesOn: "2026-01-19",
  steps: [
    { id: "created", on: "2026-01-12" },
    { id: "primary", on: "2026-01-19" },
    { id: "renewal", on: RENEWS },
  ],
};

const options = { prices, teams: [{ id: team.id, name: team.name }], sources: [] };

/** A sponsor sees a team and a button to add to it. Anyone else sees their own seat. */
const overview = (sponsor: boolean): OverviewData => ({
  today: DAY,
  viewer: { personId: ME, name: "Sample Sponsor", sponsor },
  seats: times(sponsor ? 3 : 1, seat),
  recentBills: times(3, bill),
  prices,
  cycle,
  asked: null,
});

const teamPage: TeamData = {
  seats: times(5, seat),
  moves: [],
  links: [],
  requests: [],
  options,
  me: ME,
};

const billing: BillingData = {
  hcb: "connected",
  bills: times(6, (i) => ({ ...bill(i), payLink: null })),
  sources: [],
};

const mcpServers: McpServersData = {
  apps: [],
  servers: times(4, (i) => ({
    id: `server${i}`,
    name: "Sample server",
    url: "https://example.com/mcp",
    owner: "Sample Person",
    dataAccess: "Reads public project pages",
  })),
  mine: [],
};

const activity: ActivityItem[] = times(8, (i) => ({
  id: `item${i}`,
  type: "change",
  what: "member.remind",
  who: "Sample Sponsor",
  about: "Sample Person",
  sent: true,
  text: null,
  on: i < 4 ? DAY : "2026-01-09",
}));

const admin: AdminData = {
  renewsOn: RENEWS,
  seats: { limit: 150, taken: 100, standard: 80, premium: 15, waiting: 5 },
  queue: { tasks: 3, oldestDays: 2, moves: 1, links: 0, refunds: 0, mismatches: 0, mcp: 1 },
  money: { due: 100000, failed: 0, collected: 100000, invoice: null },
  teams: times(4, (i) => ({ ...team, id: `team${i}`, members: 5, cents: 12500, unpaid: 0 })),
};

const members: MembersData = { seats: times(10, seat), options, me: ME };

const mcpRequests: McpRequestsData = {
  waiting: times(2, (i) => ({
    id: `request${i}`,
    requesterId: "person1",
    name: "Sample server",
    url: "https://example.com/mcp",
    owner: "Sample Person",
    auth: "oauth",
    repoUrl: null,
    dataAccess: "Reads public project pages",
    status: "waiting",
    reviewerId: null,
    reviewedAt: null,
    createdAt: new Date(0),
    asked: DAY,
    requester: "Sample Person",
    reviewer: null,
    duplicateOf: null,
  })),
  answered: [],
  canApprove: true,
};

const queue: QueueData = {
  listOn: DAY,
  mismatches: [],
  unknown: [],
  donations: [],
  toCheck: 0,
  teams: [],
  tasks: times(4, (i) => ({
    id: `task${i}`,
    action: "invite",
    from: null,
    to: "standard",
    name: "Sample Person",
    email: "person@example.com",
    purpose: "Building the event site",
    days: 1,
    reopened: false,
  })),
  unpaid: [],
  refunds: [],
  moves: [],
  links: [],
};

export const samples = {
  overview,
  team: teamPage,
  billing,
  mcpServers,
  activity,
  admin,
  members,
  queue,
  mcpRequests,
};

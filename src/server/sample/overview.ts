// Invented people, programs and money. Nothing here comes from a real Hack Club record.

import { scheduleFor, type StepId } from "~/lib/billing/calendar";
import type { Seat } from "~/lib/seats";

export type Member = {
  id: string;
  name: string;
  email: string;
  seat: Seat;
  status: "active" | "queued";
  /** Null when the member pays for their own seat. */
  sourceId: string | null;
  /** Whether this month's renewal bill is paid. */
  paid: boolean;
  usagePercent: number;
};

const members: Member[] = [
  {
    id: "robin",
    name: "Robin Vale",
    email: "robin@example.org",
    seat: "premium",
    status: "active",
    sourceId: "lighthouse",
    paid: false,
    usagePercent: 82,
  },
  {
    id: "theo",
    name: "Theo Lind",
    email: "theo@example.net",
    seat: "standard",
    status: "active",
    sourceId: "lighthouse",
    paid: false,
    usagePercent: 4,
  },
  {
    id: "kit",
    name: "Kit Arroyo",
    email: "kit@example.com",
    seat: "premium",
    status: "queued",
    sourceId: "maps",
    paid: false,
    usagePercent: 64,
  },
  {
    id: "juno",
    name: "Juno Park",
    email: "juno@example.com",
    seat: "standard",
    status: "active",
    sourceId: null,
    paid: false,
    usagePercent: 38,
  },
  {
    id: "wren",
    name: "Wren Abbey",
    email: "wren@example.net",
    seat: "standard",
    status: "active",
    sourceId: null,
    paid: true,
    usagePercent: 21,
  },
];

const renewsOn = "2027-01-26";
const schedule = scheduleFor(renewsOn);

export const sampleOverview = {
  today: "2027-01-11",
  viewer: { id: "robin", name: "Robin Vale", seat: "premium" as Seat },
  members,
  sources: [
    { id: "lighthouse", name: "Lighthouse Program", role: "primary" as const },
    { id: "maps", name: "Map Club", role: "member" as const },
    { id: "reading", name: "Reading Room", role: "backup" as const },
  ],
  cycle: {
    renewsOn,
    chargesOn: schedule.primary,
    steps: (Object.keys(schedule) as StepId[]).map((id) => ({ id, on: schedule[id] })),
  },
  recentBills: [
    {
      code: "CM-1042",
      on: "2027-01-08",
      kind: "upgrade" as const,
      detail: "Kit Arroyo",
      cents: 1859,
      status: "paid" as const,
    },
    {
      code: "CM-1031",
      on: "2026-12-13",
      kind: "renewal" as const,
      detail: "3 seats",
      cents: 5600,
      status: "paid" as const,
    },
    {
      code: "CM-1017",
      on: "2026-11-13",
      kind: "renewal" as const,
      detail: "2 seats",
      cents: 4800,
      status: "paid" as const,
    },
  ],
};

export type Overview = typeof sampleOverview;

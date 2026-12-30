// Monet's own tables. The rules that must never break are constraints here, not only code.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const seat = (name: string) => text(name, { enum: ["standard", "premium"] });

/** hca_id stays empty for someone a sponsor added who has not signed in to Monet yet. */
export const people = pgTable("people", {
  id: id(),
  hcaId: text("hca_id").unique(),
  slackId: text("slack_id"),
  name: text("name").notNull(),
  role: text("role", { enum: ["member", "sponsor", "operator", "owner"] })
    .notNull()
    .default("member"),
  createdAt: createdAt(),
});

export const claudeAccounts = pgTable(
  "claude_accounts",
  {
    id: id(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
    /** Often not the email someone uses for Hack Club Auth, so nobody is matched on it. */
    claudeEmail: text("claude_email").notNull().unique(),
    status: text("status", {
      enum: [
        "requested",
        "awaiting_payment",
        "queued",
        "invited",
        "active",
        "suspended",
        "removed",
      ],
    }).notNull(),
    seat: seat("seat"),
    /** Already paid for, but no admin has done it in Claude yet. */
    goalSeat: seat("goal_seat"),
    /** A downgrade waiting for renewal. */
    renewalSeat: seat("renewal_seat"),
    /** The renewal it waits for. Asked on renewal day itself, that is the next one. */
    renewalSeatFrom: date("renewal_seat_from"),
    lastSeenInCsvAt: timestamp("last_seen_in_csv_at", { withTimezone: true }),
    /** For the link that connects this seat to the person it is for. Only its hash is kept. */
    setupTokenHash: text("setup_token_hash").unique(),
    setupExpiresAt: timestamp("setup_expires_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("claude_accounts_person_idx").on(t.personId),
    check("claude_accounts_email_lowercase", sql`${t.claudeEmail} = lower(${t.claudeEmail})`),
  ],
);

/**
 * Someone says a Claude email is theirs, and a sponsor or admin answers. The email is kept as typed,
 * and what it belongs to is looked up each time, because that can change while it waits.
 */
export const linkRequests = pgTable(
  "link_requests",
  {
    id: id(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
    claudeEmail: text("claude_email").notNull(),
    status: text("status", { enum: ["waiting", "accepted", "declined", "canceled"] })
      .notNull()
      .default("waiting"),
    reviewerId: text("reviewer_id").references(() => people.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("link_requests_email_idx").on(t.claudeEmail),
    uniqueIndex("link_requests_one_waiting_idx")
      .on(t.personId)
      .where(sql`${t.status} = 'waiting'`),
    check("link_requests_email_lowercase", sql`${t.claudeEmail} = lower(${t.claudeEmail})`),
    check(
      "link_requests_reviewed",
      sql`${t.status} in ('waiting', 'canceled') or ${t.reviewerId} is not null`,
    ),
  ],
);

export const teams = pgTable("teams", {
  id: id(),
  sponsorId: text("sponsor_id")
    .notNull()
    .unique()
    .references(() => people.id),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/** Someone's own HCB login. Monet only moves money that this person could move. */
export const hcbConnections = pgTable("hcb_connections", {
  id: id(),
  personId: text("person_id")
    .notNull()
    .unique()
    .references(() => people.id),
  hcbUserId: text("hcb_user_id").notNull(),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** On the team of the organization that collects the money, so able to send refunds from it. */
  onClearinghouse: boolean("on_clearinghouse").notNull(),
  /** Set when HCB stops accepting it. The person has to connect again. */
  brokenAt: timestamp("broken_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** rank is 1 for someone's primary source and 2 for their backup. */
export const fundingSources = pgTable(
  "funding_sources",
  {
    id: id(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
    hcbOrgId: text("hcb_org_id").notNull(),
    label: text("label").notNull(),
    rank: integer("rank"),
    monthlyCapCents: integer("monthly_cap_cents"),
    autopay: boolean("autopay").notNull().default(true),
  },
  (t) => [
    uniqueIndex("funding_sources_person_org_idx").on(t.personId, t.hcbOrgId),
    uniqueIndex("funding_sources_person_rank_idx").on(t.personId, t.rank),
    check("funding_sources_rank", sql`${t.rank} in (1, 2)`),
    check("funding_sources_cap", sql`${t.monthlyCapCents} >= 0`),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    payerId: text("payer_id")
      .notNull()
      .references(() => people.id),
    fundingOverrideId: text("funding_override_id").references(() => fundingSources.id),
    /** What a sponsored member will use Claude for. Empty for a sponsor's own seat. */
    purpose: text("purpose"),
    startsAt: createdAt(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
  },
  (t) => [
    index("memberships_team_idx").on(t.teamId),
    uniqueIndex("memberships_one_current_idx")
      .on(t.accountId)
      .where(sql`${t.endsAt} is null`),
  ],
);

export const teamMoves = pgTable(
  "team_moves",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    fromTeamId: text("from_team_id")
      .notNull()
      .references(() => teams.id),
    toTeamId: text("to_team_id")
      .notNull()
      .references(() => teams.id),
    fromAcceptedAt: timestamp("from_accepted_at", { withTimezone: true }),
    toAcceptedAt: timestamp("to_accepted_at", { withTimezone: true }),
    status: text("status", { enum: ["waiting", "done", "declined"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("team_moves_one_waiting_idx")
      .on(t.accountId)
      .where(sql`${t.status} = 'waiting'`),
  ],
);

/** A member asking the sponsor who pays for them to change their seat. */
export const seatRequests = pgTable(
  "seat_requests",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    seat: seat("seat").notNull(),
    status: text("status", { enum: ["waiting", "accepted", "declined"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("seat_requests_one_waiting_idx")
      .on(t.accountId)
      .where(sql`${t.status} = 'waiting'`),
  ],
);

export const cycles = pgTable(
  "cycles",
  {
    id: id(),
    startsOn: date("starts_on").notNull(),
    renewsOn: date("renews_on").notNull().unique(),
    /** What Anthropic really charged, typed in by an operator. */
    invoiceCents: integer("invoice_cents"),
  },
  (t) => [check("cycles_order", sql`${t.startsOn} < ${t.renewsOn}`)],
);

export const seatTasks = pgTable(
  "seat_tasks",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    action: text("action", { enum: ["invite", "change_seat", "suspend", "remove"] }).notNull(),
    fromSeat: seat("from_seat"),
    toSeat: seat("to_seat"),
    dueOn: date("due_on").notNull(),
    /** Whoever marked it as done. */
    assigneeId: text("assignee_id").references(() => people.id),
    /** `clicked` is what an admin says. `verified` is when Claude's member list agrees. */
    status: text("status", { enum: ["open", "clicked", "verified", "canceled"] })
      .notNull()
      .default("open"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    /** Set when it was marked as done, but Claude's member list showed otherwise. */
    reopenedOn: date("reopened_on"),
    createdAt: createdAt(),
  },
  (t) => [
    index("seat_tasks_status_idx").on(t.status),
    uniqueIndex("seat_tasks_one_open_idx")
      .on(t.accountId)
      .where(sql`${t.status} = 'open'`),
  ],
);

export const csvImports = pgTable("csv_imports", {
  id: id(),
  uploadedById: text("uploaded_by_id")
    .notNull()
    .references(() => people.id),
  rowCount: integer("row_count").notNull(),
  sha256: text("sha256").notNull(),
  /** When the file was exported. Changes made after that are not in it. */
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Claude's member list as last imported. Each import replaces all of it. */
export const claudeMembers = pgTable("claude_members", {
  email: text("email").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  status: text("status", { enum: ["active", "pending"] }).notNull(),
  seat: seat("seat"),
});

/** Bills and batches share one run of codes, so a code in HCB's ledger means one thing. */
export const paymentCode = pgSequence("payment_code", { startWith: 1001 });
const code = () =>
  text("code")
    .notNull()
    .unique()
    .default(sql`'CM-' || nextval('payment_code')`);
const kind = () => text("kind", { enum: ["renewal", "upgrade", "new_seat", "plan"] }).notNull();

export const bills = pgTable(
  "bills",
  {
    id: id(),
    code: code(),
    cycleId: text("cycle_id")
      .notNull()
      .references(() => cycles.id),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    payerId: text("payer_id")
      .notNull()
      .references(() => people.id),
    kind: kind(),
    /** The seat this pays for. */
    seat: seat("seat").notNull(),
    amountCents: integer("amount_cents").notNull(),
    status: text("status", { enum: ["open", "charging", "paid", "canceled"] })
      .notNull()
      .default("open"),
    /** The day the payer was last told this amount. */
    billedOn: date("billed_on").notNull(),
    /** Why the daily job could not charge it, so the payer has to act. */
    hold: text("hold", { enum: ["no_source", "autopay_off", "over_cap"] }),
    finalNoticeOn: date("final_notice_on"),
    /** Only for a plan: how many renewals it pays for, and once paid, the first of them. */
    months: integer("months"),
    coversFrom: date("covers_from"),
    seatTaskId: text("seat_task_id").references(() => seatTasks.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("bills_account_idx").on(t.accountId),
    index("bills_payer_idx").on(t.payerId),
    uniqueIndex("bills_one_open_idx")
      .on(t.cycleId, t.accountId, t.kind)
      .where(sql`${t.status} = 'open'`),
    check("bills_amount", sql`${t.amountCents} >= 0`),
    check("bills_code", sql`${t.code} like 'CM-%'`),
    check("bills_plan", sql`(${t.kind} = 'plan') = (${t.months} is not null)`),
    check("bills_plan_months", sql`${t.months} in (6, 12)`),
  ],
);

export const paymentBatches = pgTable(
  "payment_batches",
  {
    id: id(),
    code: code(),
    cycleId: text("cycle_id")
      .notNull()
      .references(() => cycles.id),
    sourceId: text("source_id")
      .notNull()
      .references(() => fundingSources.id),
    kind: kind(),
    role: text("role", { enum: ["first", "backup"] }).notNull(),
    /** The billing day it was charged on. Nothing is tried twice in one day. */
    chargedOn: date("charged_on")
      .notNull()
      .default(sql`current_date`),
    amountCents: integer("amount_cents").notNull(),
    status: text("status", { enum: ["pending", "unknown", "completed", "failed"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("payment_batches_amount", sql`${t.amountCents} > 0`),
    check("payment_batches_code", sql`${t.code} like 'CM-%'`),
  ],
);

/** settled repeats whether the batch has finished, so a bill can be in only one that has not. */
export const paymentBatchBills = pgTable(
  "payment_batch_bills",
  {
    batchId: text("batch_id")
      .notNull()
      .references(() => paymentBatches.id),
    billId: text("bill_id")
      .notNull()
      .references(() => bills.id),
    settled: boolean("settled").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.billId] }),
    uniqueIndex("payment_batch_bills_one_unsettled_idx")
      .on(t.billId)
      .where(sql`not ${t.settled}`),
  ],
);

export const paymentAttempts = pgTable("payment_attempts", {
  id: id(),
  batchId: text("batch_id")
    .notNull()
    .references(() => paymentBatches.id),
  /** Saved just before the transfer is sent. From then on it may exist, whatever happens. */
  sentAt: timestamp("sent_at", { withTimezone: true }),
  hcbTransferId: text("hcb_transfer_id").unique(),
  /** The line in the sender's ledger, which is how HCB says how a transfer is going. */
  hcbTransactionId: text("hcb_transaction_id"),
  status: text("status", { enum: ["pending", "unknown", "completed", "failed"] }).notNull(),
  startedAt: createdAt(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    billId: text("bill_id")
      .notNull()
      .references(() => bills.id),
    amountCents: integer("amount_cents").notNull(),
    reason: text("reason", {
      enum: ["not_renewing", "smaller_seat", "never_delivered"],
    }).notNull(),
    status: text("status", { enum: ["waiting", "sending", "sent", "canceled"] })
      .notNull()
      .default("waiting"),
    approvedById: text("approved_by_id").references(() => people.id),
    /** As for payment_attempts. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    hcbTransferId: text("hcb_transfer_id").unique(),
    hcbTransactionId: text("hcb_transaction_id"),
    /** HCB turned it down, so it waits for an operator again. */
    refusedOn: date("refused_on"),
    createdAt: createdAt(),
  },
  (t) => [
    index("refunds_bill_idx").on(t.billId),
    check("refunds_amount", sql`${t.amountCents} > 0`),
    check(
      "refunds_approved",
      sql`${t.status} in ('waiting', 'canceled') or ${t.approvedById} is not null`,
    ),
  ],
);

/** Someone paying for their own seat with HCB's monthly donations, on their own card. */
export const monthlyDonations = pgTable(
  "monthly_donations",
  {
    id: id(),
    code: code(),
    accountId: text("account_id")
      .notNull()
      .references(() => claudeAccounts.id),
    payerId: text("payer_id")
      .notNull()
      .references(() => people.id),
    amountCents: integer("amount_cents").notNull(),
    status: text("status", { enum: ["waiting", "active", "ended"] })
      .notNull()
      .default("waiting"),
    /** Learned from the first charge. It stays the same, even if the donor hides their name. */
    hcbDonorId: text("hcb_donor_id").unique(),
    lastPaidOn: date("last_paid_on"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("monthly_donations_one_idx")
      .on(t.accountId)
      .where(sql`${t.status} <> 'ended'`),
    check("monthly_donations_amount", sql`${t.amountCents} > 0`),
    check("monthly_donations_code", sql`${t.code} like 'CM-%'`),
  ],
);

/** Each donation counts once. One with no bill had a code that fits nothing, so an admin looks. */
export const donations = pgTable(
  "donations",
  {
    hcbDonationId: text("hcb_donation_id").primaryKey(),
    monthlyId: text("monthly_id").references(() => monthlyDonations.id),
    billId: text("bill_id").references(() => bills.id),
    code: text("code"),
    closedById: text("closed_by_id").references(() => people.id),
    amountCents: integer("amount_cents").notNull(),
    receivedOn: date("received_on").notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("donations_amount", sql`${t.amountCents} > 0`)],
);

/** Servers people want for everyone. An owner adds the approved ones in Claude by hand. */
export const mcpRequests = pgTable(
  "mcp_requests",
  {
    id: id(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => people.id),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** Who looks after the server, as the requester wrote it. */
    owner: text("owner").notNull(),
    auth: text("auth", { enum: ["none", "oauth", "key"] }).notNull(),
    repoUrl: text("repo_url"),
    dataAccess: text("data_access").notNull(),
    status: text("status", { enum: ["waiting", "approved", "declined"] })
      .notNull()
      .default("waiting"),
    reviewerId: text("reviewer_id").references(() => people.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("mcp_requests_status_idx").on(t.status),
    check("mcp_requests_reviewed", sql`${t.status} = 'waiting' or ${t.reviewerId} is not null`),
  ],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedById: text("updated_by_id").references(() => people.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A trigger in the migration refuses to change or delete these rows. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    /** Empty when the daily job did it, or someone did it in Airtable. */
    actorId: text("actor_id").references(() => people.id),
    via: text("via", { enum: ["web", "mcp", "job", "airtable"] }).notNull(),
    action: text("action").notNull(),
    target: text("target").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_target_idx").on(t.target)],
);

/**
 * What a team name or purpose was when Monet and Airtable last agreed, by team or seat. It shows
 * which side changed since.
 */
export const airtableEdits = pgTable("airtable_edits", {
  id: text("id").primaryKey(),
  value: text("value").notNull(),
});

/** Everything Monet would send anywhere is written here first. */
export const outbox = pgTable(
  "outbox",
  {
    id: id(),
    channel: text("channel", { enum: ["slack", "email", "hcb", "claude"] }).notNull(),
    payload: jsonb("payload").notNull(),
    /** Doing the same thing twice writes one row, so nothing is sent twice. */
    dedupeKey: text("dedupe_key").notNull().unique(),
    dryRun: boolean("dry_run").notNull(),
    /** Given to Slack or Airtable, or to a stand-in during the dry run. */
    handledAt: timestamp("handled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [check("outbox_dry_run_never_sent", sql`not (${t.dryRun} and ${t.sentAt} is not null)`)],
);

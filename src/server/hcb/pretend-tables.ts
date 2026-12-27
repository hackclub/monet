// The pretend HCB's own records. Nothing else in Monet reads them, and they go away at cutover.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const pretendOrganizations = pgTable(
  "pretend_hcb_organizations",
  { id: id(), name: text("name").notNull(), balanceCents: integer("balance_cents").notNull() },
  (t) => [check("pretend_hcb_balance", sql`${t.balanceCents} >= 0`)],
);

export const pretendMembers = pgTable(
  "pretend_hcb_members",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => pretendOrganizations.id),
    /** Who this is in Monet, since the pretend HCB has no accounts of its own. */
    userId: text("user_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] })],
);

export const pretendTransfers = pgTable("pretend_hcb_transfers", {
  id: id(),
  fromId: text("from_id")
    .notNull()
    .references(() => pretendOrganizations.id),
  toId: text("to_id")
    .notNull()
    .references(() => pretendOrganizations.id),
  cents: integer("cents").notNull(),
  name: text("name").notNull(),
  status: text("status", { enum: ["pending", "completed", "rejected"] }).notNull(),
  requestedBy: text("requested_by").notNull(),
  createdAt: createdAt(),
});

export const pretendDonations = pgTable("pretend_hcb_donations", {
  id: id(),
  donorId: text("donor_id"),
  donorName: text("donor_name").notNull(),
  message: text("message").notNull(),
  cents: integer("cents").notNull(),
  donatedOn: date("donated_on").notNull(),
  refunded: boolean("refunded").notNull().default(false),
});

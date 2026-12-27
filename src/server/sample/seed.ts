// Invented people, programs and money. Nothing here comes from a real Hack Club record.
import { cycleOn, isCollecting, addDays, scheduleFor } from "~/lib/billing/calendar";
import type { Role } from "~/lib/roles";
import { SEAT_CENTS, type Seat } from "~/lib/seats";
import type { Db } from "~/server/db";
import { saveLogin } from "~/server/hcb/connections";
import { setUpPretendUser, tokensFor } from "~/server/hcb/pretend";
import { pretendMembers, pretendOrganizations } from "~/server/hcb/pretend-tables";
import {
  auditLog,
  bills,
  claudeAccounts,
  cycles,
  fundingSources,
  mcpRequests,
  memberships,
  outbox,
  paymentBatchBills,
  paymentBatches,
  people,
  refunds,
  seatRequests,
  seatTasks,
  teamMoves,
  teams,
} from "~/server/db/schema";

type Status = "active" | "queued" | "awaiting_payment" | "suspended";
type Sample = { name: string; seat: Seat; status?: Status; pays?: true; paid?: true };

const TEAMS: { sponsor: string; role: Role; name: string; sources: string[]; members: Sample[] }[] =
  [
    {
      sponsor: "Robin Vale",
      role: "sponsor",
      name: "Lighthouse",
      sources: ["Lighthouse Program", "Reading Room"],
      members: [
        { name: "Theo Lind", seat: "standard" },
        { name: "Kit Arroyo", seat: "premium", status: "queued" },
        { name: "Juno Park", seat: "standard", pays: true },
        { name: "Wren Abbey", seat: "standard", pays: true, paid: true },
        { name: "Ola Finch", seat: "standard", status: "suspended" },
      ],
    },
    {
      sponsor: "Sage Moreau",
      role: "sponsor",
      name: "Map Club",
      sources: ["Map Club"],
      members: [
        { name: "Bex Tolland", seat: "premium", paid: true },
        { name: "Idris Quill", seat: "standard", paid: true },
        { name: "Pia Rook", seat: "standard", status: "awaiting_payment" },
      ],
    },
    {
      sponsor: "Marlow Dean",
      role: "operator",
      name: "Workshop",
      sources: ["Workshop Fund"],
      members: [
        { name: "Nell Ashby", seat: "standard" },
        { name: "Cass Oriel", seat: "premium" },
      ],
    },
  ];

/** Fills an empty database. Returns the people by name, so a test can sign in as one of them. */
export function seed(db: Db, today: string) {
  return db.transaction(async (tx) => {
    if ((await tx.$count(claudeAccounts)) > 0)
      throw new Error("This database already has seats in it, so nothing was added.");
    const ids: Record<string, string> = {};
    const accounts: Record<string, string> = {};
    let refundSource: string | undefined;
    const teamIds: Record<string, string> = {};
    const person = async (name: string, role: Role = "member") => {
      // Sponsors have signed in before. The people they added have not.
      const hcaId = role === "member" ? null : `sample!${name}`;
      const [row] = await tx.insert(people).values({ name, role, hcaId }).returning();
      return (ids[name] = row!.id);
    };
    const cycle = cycleOn(today);
    const previous = cycleOn(addDays(cycle.startsOn, -1));
    const [now] = await tx.insert(cycles).values(cycle).returning();
    const [before] = await tx.insert(cycles).values(previous).returning();
    const billsAreOut = isCollecting(scheduleFor(cycle.renewsOn), today);

    for (const { sponsor, role, name, sources, members } of TEAMS) {
      const sponsorId = await person(sponsor, role);
      const [team] = await tx.insert(teams).values({ sponsorId, name }).returning();
      teamIds[name] = team!.id;
      const sourceRows = await tx
        .insert(fundingSources)
        .values(
          sources.map((label, i) => ({
            personId: sponsorId,
            hcbOrgId: `sample-${label.toLowerCase().replaceAll(" ", "-")}`,
            label,
            rank: i + 1,
            monthlyCapCents: i === 0 ? 30_000 : null,
          })),
        )
        .returning();
      refundSource ??= sourceRows[0]!.id;
      const admin = role === "operator";
      await setUpPretendUser(tx, { personId: sponsorId, name: sponsor, admin });
      await tx
        .insert(pretendOrganizations)
        .values(sourceRows.map((s) => ({ id: s.hcbOrgId, name: s.label, balanceCents: 100_000 })));
      await tx
        .insert(pretendMembers)
        .values(sourceRows.map((s) => ({ organizationId: s.hcbOrgId, userId: sponsorId })));
      await saveLogin(tx, {
        personId: sponsorId,
        hcbUserId: sponsorId,
        onClearinghouse: admin,
        tokens: tokensFor(sponsorId),
      });
      const paidBefore: { id: string; cents: number }[] = [];
      const everyone: Sample[] = [{ name: sponsor, seat: "premium" }, ...members];
      for (const { name: member, seat, status = "active", pays, paid } of everyone) {
        const personId = ids[member] ?? (await person(member));
        const holds = status === "active" || status === "queued";
        const [account] = await tx
          .insert(claudeAccounts)
          .values({
            personId,
            claudeEmail: `${member.split(" ")[0]!.toLowerCase()}@example.org`,
            status,
            seat: status === "active" ? seat : null,
            goalSeat: status === "queued" ? seat : null,
          })
          .returning();
        const accountId = (accounts[member] = account!.id);
        const payerId = pays ? personId : sponsorId;
        await tx.insert(memberships).values({
          teamId: team!.id,
          accountId,
          payerId,
          purpose: personId === sponsorId ? null : "Writing guides and lesson plans",
        });
        const bill = { accountId, payerId, seat, amountCents: SEAT_CENTS[seat] };
        if (status === "active") {
          const [old] = await tx
            .insert(bills)
            .values({
              ...bill,
              cycleId: before!.id,
              kind: "renewal",
              status: "paid",
              billedOn: scheduleFor(previous.renewsOn).created,
            })
            .returning();
          if (!pays) paidBefore.push({ id: old!.id, cents: bill.amountCents });
        }
        if (holds && (billsAreOut || paid))
          await tx.insert(bills).values({
            ...bill,
            cycleId: now!.id,
            kind: "renewal",
            status: paid ? "paid" : "open",
            billedOn: scheduleFor(cycle.renewsOn).created,
          });
        if (status === "queued") {
          const [task] = await tx
            .insert(seatTasks)
            .values({ accountId, action: "invite", toSeat: seat, dueOn: today })
            .returning();
          await tx.insert(bills).values({
            ...bill,
            cycleId: now!.id,
            kind: "new_seat",
            amountCents: 1290,
            status: "paid",
            billedOn: cycle.startsOn,
            seatTaskId: task!.id,
          });
        }
        if (status === "awaiting_payment")
          await tx.insert(bills).values({
            ...bill,
            cycleId: now!.id,
            kind: "new_seat",
            amountCents: 258,
            billedOn: today,
          });
      }
      const [batch] = await tx
        .insert(paymentBatches)
        .values({
          cycleId: before!.id,
          sourceId: sourceRows[0]!.id,
          kind: "renewal",
          role: "first",
          amountCents: paidBefore.reduce((sum, bill) => sum + bill.cents, 0),
          status: "completed",
        })
        .returning();
      await tx
        .insert(paymentBatchBills)
        .values(paidBefore.map(({ id }) => ({ batchId: batch!.id, billId: id, settled: true })));
    }

    // Something for each page that lists work.
    const [refunded] = await tx
      .insert(bills)
      .values({
        cycleId: now!.id,
        accountId: accounts["Ola Finch"]!,
        payerId: ids["Robin Vale"]!,
        kind: "upgrade",
        seat: "premium",
        amountCents: 1755,
        status: "paid",
        billedOn: cycle.startsOn,
      })
      .returning();
    const [charge] = await tx
      .insert(paymentBatches)
      .values({
        cycleId: now!.id,
        sourceId: refundSource!,
        kind: "upgrade",
        role: "first",
        amountCents: 1755,
        status: "completed",
      })
      .returning();
    await tx
      .insert(paymentBatchBills)
      .values({ batchId: charge!.id, billId: refunded!.id, settled: true });
    await tx
      .insert(refunds)
      .values({ billId: refunded!.id, amountCents: 1755, reason: "never_delivered" });
    await tx.insert(seatRequests).values({
      accountId: accounts["Theo Lind"]!,
      seat: "premium",
      status: "waiting",
    });
    await tx.insert(teamMoves).values({
      accountId: accounts["Idris Quill"]!,
      fromTeamId: teamIds["Map Club"]!,
      toTeamId: teamIds.Lighthouse!,
      fromAcceptedAt: new Date(),
      status: "waiting",
    });
    const server = {
      auth: "oauth" as const,
      owner: "Marlow Dean",
      requesterId: ids["Robin Vale"]!,
    };
    await tx.insert(mcpRequests).values([
      {
        ...server,
        name: "Atlas",
        url: "https://atlas.example.org/mcp",
        dataAccess: "Public maps. It cannot change anything.",
        status: "approved",
        reviewerId: ids["Marlow Dean"]!,
        createdAt: new Date(Date.now() - 86_400_000),
      },
      {
        ...server,
        name: "Atlas Search",
        url: "https://atlas.example.org/search/mcp",
        repoUrl: "https://example.org/atlas-search",
        dataAccess: "Public maps, and the searches people make.",
      },
    ]);
    await tx.insert(auditLog).values([
      {
        actorId: ids["Robin Vale"]!,
        via: "web",
        action: "member.add",
        target: accounts["Kit Arroyo"]!,
      },
      {
        actorId: ids["Theo Lind"]!,
        via: "web",
        action: "seat.ask",
        target: accounts["Theo Lind"]!,
      },
    ]);
    await tx.insert(outbox).values({
      channel: "slack",
      dryRun: true,
      dedupeKey: "sample:seat-request",
      payload: { to: ids["Robin Vale"]!, notice: "seat_request" },
    });
    return ids;
  });
}

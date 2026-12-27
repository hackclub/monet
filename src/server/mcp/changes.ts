// Changes an app asks for. Asking only tries the change and undoes it, to see what it would do.
// The person then confirms those exact words, on the website whenever money or a seat is involved.
import { TRPCError } from "@trpc/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";

import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { Seat } from "~/lib/seats";
import { refuse, type ActionContext, type Tx } from "~/server/actions/core";
import { mcpRequestSchema } from "~/server/actions/mcp";
import { createCaller } from "~/server/api/root";
import type { Viewer } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import {
  claudeAccounts,
  mcpChanges,
  memberships,
  oauthClient,
  people,
  seatTasks,
  teams,
} from "~/server/db/schema";
import { priceView, seatViews } from "~/server/views/seats";

const words = copy.apps.changes;
const HOUR = 3_600_000;

const seat = z.enum(["standard", "premium"]);
const memberId = z
  .uuid()
  .describe("From list_team. Leave out for the person's own seat")
  .optional();

type Outcome = { summary: string[]; confirmIn: "website" | "chat" };
type Work = { ctx: ActionContext; call: ReturnType<typeof createCaller> };
const kind = <S extends z.ZodObject>(
  schema: S,
  run: (work: Work, input: z.output<S>) => Promise<Outcome>,
) => ({ schema, run: (work: Work, input: unknown) => run(work, schema.parse(input)) });

/** Only looked up after the action has checked that the viewer may touch this seat. */
async function readSeat(ctx: ActionContext, accountId: string) {
  const [found] = await seatViews(ctx, eq(claudeAccounts.id, accountId));
  return found ?? refuse("noSuchMember", "NOT_FOUND");
}

async function ownSeat({ db, viewer }: ActionContext) {
  const [found] = await db
    .select({ id: claudeAccounts.id })
    .from(claudeAccounts)
    .innerJoin(
      memberships,
      and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
    )
    .where(eq(claudeAccounts.personId, viewer.personId));
  return found?.id ?? refuse("noOwnSeat");
}

const monthlyPrice = async (ctx: ActionContext, of: Seat) =>
  formatCents((await priceView(ctx)).monthly[of]);

export const CHANGES = {
  request_seat_change: kind(z.object({ memberId, seat }), async ({ ctx, call }, input) => {
    const accountId = input.memberId ?? (await ownSeat(ctx));
    const { status, cents } = await call.members.changeSeat({ accountId, seat: input.seat });
    const { name, payer, team } = await readSeat(ctx, accountId);
    const to = copy.seat[input.seat];
    if (status === "asked")
      return { summary: words.askSeat(name, to, team.sponsor), confirmIn: "chat" };
    const { renewsOn } = await priceView(ctx);
    const summary = {
      billed: [
        words.upgrade(name, to),
        words.pays(payer.name, formatCents(cents), await monthlyPrice(ctx, input.seat)),
      ],
      scheduled: [words.downgrade(name, to, renewsOn)],
      undone: [words.keep(name, to)],
    }[status];
    return { summary, confirmIn: "website" };
  }),

  add_member: kind(
    z.object({
      email: z.email().max(254).describe("The email they use for Claude"),
      seat,
      payer: z.enum(["sponsor", "member"]).describe("Who pays: the team's sponsor or the member"),
      name: z.string().max(100).optional(),
      purpose: z
        .string()
        .max(500)
        .describe("What they will use Claude for. Needed for anyone but the person asking")
        .optional(),
      self: z.boolean().describe("True when people add their own seat").optional(),
      teamId: z.uuid().describe("Only operators can add to a team that is not theirs").optional(),
    }),
    async ({ ctx, call }, input) => {
      const { accountId, cents, had } = await call.members.add(input);
      const added = await readSeat(ctx, accountId);
      const monthly = await monthlyPrice(ctx, input.seat);
      return {
        summary: [
          words.add(added.name, added.email, added.team.name, copy.seat[input.seat]),
          ...(had ? [words.alreadyIn(copy.seat[had])] : []),
          had && cents === 0
            ? words.paysLater(added.payer.name, monthly)
            : words.pays(added.payer.name, formatCents(cents), monthly),
          ...(added.purpose ? [words.purpose(added.purpose)] : []),
        ],
        confirmIn: "website",
      };
    },
  ),

  move_member: kind(
    z.object({ memberId: z.uuid().describe("From list_team"), teamId: z.uuid() }),
    async ({ ctx, call }, input) => {
      const accountId = input.memberId;
      // Nothing about them is shown unless the move below is allowed.
      const before = await readSeat(ctx, accountId);
      const { status } = await call.members.move({ accountId, toTeamId: input.teamId });
      const [to] = await ctx.db.select().from(teams).where(eq(teams.id, input.teamId));
      const after = await readSeat(ctx, accountId);
      const line = status === "done" ? words.move : words.askMove;
      return {
        summary: [
          line(before.name, before.team.name, to!.name),
          ...(status === "done" ? [words.payer(after.payer.name, after.name)] : []),
        ],
        confirmIn: "website",
      };
    },
  ),

  set_member_funding: kind(
    z.object({
      memberId,
      payer: z.enum(["sponsor", "member"]),
      sourceId: z
        .uuid()
        .describe("An HCB source just for this member, from list_my_bills. It must be the payer's")
        .optional(),
    }),
    async ({ ctx, call }, { memberId: chosen, ...input }) => {
      const accountId = chosen ?? (await ownSeat(ctx));
      await call.members.setPayer({ accountId, ...input });
      const { name, payer, source } = await readSeat(ctx, accountId);
      return {
        summary: [
          words.payer(payer.name, name),
          ...(source && source.label ? [words.source(source.label)] : []),
        ],
        confirmIn: "website",
      };
    },
  ),

  request_org_mcp: kind(mcpRequestSchema, async ({ call }, input) => {
    await call.mcp.request(input);
    return { summary: words.server(input.name, input.url), confirmIn: "chat" };
  }),

  complete_task: kind(
    z.object({ taskId: z.uuid().describe("From list_queue") }),
    async ({ ctx, call }, { taskId }) => {
      const [found] = await ctx.db
        .select({ task: seatTasks, email: claudeAccounts.claudeEmail, name: people.name })
        .from(seatTasks)
        .innerJoin(claudeAccounts, eq(claudeAccounts.id, seatTasks.accountId))
        .innerJoin(people, eq(people.id, claudeAccounts.personId))
        .where(eq(seatTasks.id, taskId));
      const toSeat = found?.task.toSeat ?? null;
      await call.admin.completeTask({ taskId, toSeat });
      const { task, name, email } = found!;
      const leaving = task.action === "suspend" || task.action === "remove";
      const change = words.taskKinds[task.action](toSeat ? copy.seat[toSeat] : "");
      return {
        summary: words.task(name, email, change),
        confirmIn: leaving ? "website" : "chat",
      };
    },
  ),
};
export type ChangeKind = keyof typeof CHANGES;

function perform(ctx: ActionContext, tx: Tx, name: ChangeKind, input: unknown) {
  // Actions open a transaction of their own, which inside this one becomes a savepoint.
  const inside = { ...ctx, db: tx as unknown as Db, via: "mcp" as const };
  return CHANGES[name].run({ ctx: inside, call: createCaller(inside) }, input);
}

class Undo extends Error {
  constructor(readonly outcome: Outcome) {
    super("Only a preview");
  }
}

/** Does the change for real, then takes it back, so the preview is never a guess. */
async function preview(ctx: ActionContext, name: ChangeKind, input: unknown): Promise<Outcome> {
  try {
    return await ctx.db.transaction(async (tx) => {
      throw new Undo(await perform(ctx, tx, name, input));
    });
  } catch (error) {
    if (error instanceof Undo) return error.outcome;
    throw error;
  }
}

export async function askForChange(
  ctx: ActionContext,
  { clientId, name, input }: { clientId: string; name: ChangeKind; input: Record<string, unknown> },
) {
  const outcome = await preview(ctx, name, input);
  const [change] = await ctx.db
    .insert(mcpChanges)
    .values({ ...outcome, personId: ctx.viewer.personId, clientId, kind: name, input })
    .returning({ id: mcpChanges.id });
  return { id: change!.id, ...outcome };
}

const waitingFor = (viewer: Viewer, id: string) =>
  and(
    eq(mcpChanges.id, id),
    eq(mcpChanges.personId, viewer.personId),
    eq(mcpChanges.status, "waiting"),
    gt(mcpChanges.createdAt, new Date(Date.now() - HOUR)),
  );

export async function readChange(db: Db, viewer: Viewer, id: string) {
  const [found] = await db
    .select({ change: mcpChanges, app: oauthClient.name })
    .from(mcpChanges)
    .innerJoin(oauthClient, eq(oauthClient.clientId, mcpChanges.clientId))
    .where(waitingFor(viewer, id));
  return found && { summary: found.change.summary, app: found.app };
}

/** `clientId` is set when an app confirms, which it may only do for its own small changes. */
export function confirmChange(
  ctx: ActionContext,
  { id, clientId }: { id: string; clientId?: string },
): Promise<{ summary: string[] }> {
  return ctx.db.transaction(async (tx) => {
    const [change] = await tx
      .select()
      .from(mcpChanges)
      .where(waitingFor(ctx.viewer, id))
      .for("update");
    if (!change || (clientId && change.clientId !== clientId)) return refuse("changeGone");
    if (clientId && change.confirmIn !== "chat") throw new TRPCError({ code: "FORBIDDEN" });
    const { summary, confirmIn } = await perform(ctx, tx, change.kind as ChangeKind, change.input);
    // Prices, payers and seats may have moved on. Then nobody has agreed to this yet.
    if (confirmIn !== change.confirmIn || summary.join("\n") !== change.summary.join("\n"))
      refuse("changeDifferent");
    await tx.update(mcpChanges).set({ status: "done" }).where(eq(mcpChanges.id, id));
    return { summary };
  });
}

export async function declineChange({ db, viewer }: ActionContext, id: string): Promise<void> {
  const declined = await db
    .update(mcpChanges)
    .set({ status: "declined" })
    .where(waitingFor(viewer, id))
    .returning({ id: mcpChanges.id });
  if (declined.length === 0) refuse("changeGone");
}

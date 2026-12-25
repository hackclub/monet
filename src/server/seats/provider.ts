import type { Seat } from "~/lib/seats";
import type { seatTasks } from "~/server/db/schema";

export type SeatTask = typeof seatTasks.$inferSelect;
export type ClaudeMember = { email: string; seat: Seat | null };

/** Every seat change goes through this, so how it reaches Claude can change on its own. */
export interface SeatProvider {
  listMembers(): Promise<ClaudeMember[]>;
  apply(task: SeatTask): Promise<"done" | "needs_operator">;
  verify(task: SeatTask): Promise<"verified" | "mismatch" | "unknown">;
}

/** The default. It touches nothing and claims nothing, so every task waits for a person. */
export class DryRunProvider implements SeatProvider {
  listMembers() {
    return Promise.resolve([]);
  }
  apply(_task: SeatTask) {
    return Promise.resolve("needs_operator" as const);
  }
  verify(_task: SeatTask) {
    return Promise.resolve("unknown" as const);
  }
}

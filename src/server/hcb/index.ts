import type { Db } from "~/server/db";
import type { Hcb } from "./client";
import { PretendHcb } from "./pretend";

/** Always the pretend one. The real one is written once cutover is approved. */
export const getHcb = (db: Db): Hcb =>
  new PretendHcb(db, process.env.BETTER_AUTH_URL ?? "http://localhost:3000");

import "server-only";

import { dayInNewYork } from "~/lib/format";
import { getViewer } from "~/server/auth";
import { db } from "~/server/db";
import type { Context } from "./trpc";

export const createTRPCContext = async (): Promise<Context> => ({
  viewer: await getViewer(),
  db,
  today: dayInNewYork(new Date()),
  via: "web",
});

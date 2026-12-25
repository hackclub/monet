import "server-only";

import { getViewer } from "~/server/auth";
import type { Context } from "./trpc";

export const createTRPCContext = async (): Promise<Context> => ({ viewer: await getViewer() });

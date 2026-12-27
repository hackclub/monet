// Sends someone to HCB to connect their account, and takes them back.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { ActionContext } from "~/server/actions/core";
import { connect } from "./connections";
import type { Hcb } from "./client";

export const CONNECT_COOKIE = "monet-hcb-connect";
export const CONNECT_SECONDS = 10 * 60;
const random = () => randomBytes(32).toString("base64url");
export const challengeFor = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");
const started = z.object({ state: z.string(), verifier: z.string(), personId: z.string() });

export function startConnect(hcb: Hcb, personId: string) {
  const [state, verifier] = [random(), random()];
  return {
    url: hcb.authorizeUrl({ state, challenge: challengeFor(verifier) }),
    /** Kept in the browser that started this, so nobody can finish it for someone else. */
    cookie: JSON.stringify({ state, verifier, personId } satisfies z.infer<typeof started>),
  };
}

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function finishConnect(
  ctx: ActionContext,
  hcb: Hcb,
  cookie: string | undefined,
  params: URLSearchParams,
): Promise<"connected" | "denied" | "failed"> {
  const start = started.safeParse(cookie && parse(cookie)).data;
  const state = params.get("state");
  if (!start || !state || !same(start.state, state) || start.personId !== ctx.viewer.personId)
    return "failed";
  if (params.get("error") === "access_denied") return "denied";
  const code = params.get("code");
  if (!code) return "failed";
  try {
    await connect(ctx, { code, verifier: start.verifier }, hcb);
    return "connected";
  } catch (error) {
    // Only the kind of error. Its message could hold a token.
    console.error(`HCB: could not connect: ${error instanceof Error ? error.name : "error"}`);
    return "failed";
  }
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

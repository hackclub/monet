import { NextResponse, type NextRequest } from "next/server";

import { env } from "~/env";
import { createTRPCContext } from "~/server/api/context";
import { getHcb } from "~/server/hcb";
import { CONNECT_COOKIE, finishConnect } from "~/server/hcb/oauth";

export async function GET(request: NextRequest) {
  const { viewer, ...ctx } = await createTRPCContext();
  if (!viewer) return NextResponse.redirect(new URL("/sign-in", env.BETTER_AUTH_URL));
  const result = await finishConnect(
    { ...ctx, viewer },
    getHcb(ctx.db),
    request.cookies.get(CONNECT_COOKIE)?.value,
    request.nextUrl.searchParams,
  );
  const response = NextResponse.redirect(new URL(`/billing?hcb=${result}`, env.BETTER_AUTH_URL));
  response.cookies.set(CONNECT_COOKIE, "", { path: "/api/hcb", maxAge: 0 });
  return response;
}

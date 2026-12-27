import { NextResponse } from "next/server";

import { env } from "~/env";
import { getViewer } from "~/server/auth";
import { db } from "~/server/db";
import { getHcb } from "~/server/hcb";
import { CONNECT_COOKIE, CONNECT_SECONDS, startConnect } from "~/server/hcb/oauth";

export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.redirect(new URL("/sign-in", env.BETTER_AUTH_URL));
  const { url, cookie } = startConnect(getHcb(db), viewer.personId);
  const response = NextResponse.redirect(new URL(url, env.BETTER_AUTH_URL));
  response.cookies.set(CONNECT_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.BETTER_AUTH_URL.startsWith("https:"),
    path: "/api/hcb",
    maxAge: CONNECT_SECONDS,
  });
  return response;
}

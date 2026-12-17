import { env, randomToken } from "@kami/core";
import { NextResponse } from "next/server";
import { secureCookies, STATE_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!env.clientId || !env.clientSecret) {
    return NextResponse.redirect(new URL("/login?error=config", env.publicUrl));
  }
  const state = randomToken(24);
  const params = new URLSearchParams({
    client_id: env.clientId,
    response_type: "code",
    redirect_uri: `${env.publicUrl}/api/auth/callback`,
    scope: "identify",
    state,
    prompt: "none",
  });
  const res = NextResponse.redirect(`https://discord.com/oauth2/authorize?${params}`);
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/api/auth", maxAge: 600 });
  return res;
}

import { env, safeEqual } from "@kami/core";
import { type NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { createSessionToken, isAllowedUser, SESSION_COOKIE, SESSION_TTL_MS, secureCookies, STATE_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

function fail(code: string) {
  const res = NextResponse.redirect(new URL(`/login?error=${code}`, env.publicUrl));
  res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth" });
  return res;
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expected = req.cookies.get(STATE_COOKIE)?.value;
  if (!code || !state || !expected || !safeEqual(state, expected)) return fail("state");

  const tokenRes = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: `${env.publicUrl}/api/auth/callback`,
    }),
    cache: "no-store",
  }).catch(() => null);
  if (!tokenRes?.ok) return fail("oauth");
  const token = (await tokenRes.json()) as { access_token?: string };
  if (!token.access_token) return fail("oauth");

  const userRes = await fetch("https://discord.com/api/v10/users/@me", { headers: { authorization: `Bearer ${token.access_token}` }, cache: "no-store" }).catch(() => null);
  if (!userRes?.ok) return fail("oauth");
  const user = (await userRes.json()) as { id: string; username: string; global_name?: string | null; avatar?: string | null };

  const ip = clientIp(req);
  if (!isAllowedUser(user.id)) {
    audit(user.id, null, "auth.denied", { username: user.username }, ip);
    return fail("forbidden");
  }

  const avatar = user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : null;
  const { token: jwt } = await createSessionToken({ id: user.id, username: user.global_name || user.username, avatar }, ip, req.headers.get("user-agent"));
  audit(user.id, null, "auth.login", { username: user.username }, ip);

  const res = NextResponse.redirect(new URL("/", env.publicUrl));
  res.cookies.set(SESSION_COOKIE, jwt, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: Math.floor(SESSION_TTL_MS / 1000) });
  res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth" });
  return res;
}

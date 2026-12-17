import { env } from "@kami/core";
import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { clientIp, originAllowed } from "@/lib/http";
import { getSession, revokeSession, SESSION_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!originAllowed(req)) return new Response("Origine refusée", { status: 403 });
  const session = await getSession();
  if (session) {
    revokeSession(session.id);
    audit(session.userId, null, "auth.logout", null, clientIp(req));
  }
  const res = NextResponse.redirect(new URL("/login", env.publicUrl), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

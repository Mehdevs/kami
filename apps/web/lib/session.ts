import { env, randomToken } from "@kami/core";
import { botOwners, dashboardSessions } from "@kami/core/db";
import { and, eq, gt, isNull } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

export const SESSION_COOKIE = "kami_session";
export const STATE_COOKIE = "kami_oauth_state";
export const SESSION_TTL_MS = 7 * 86_400_000;

export interface Session {
  id: string;
  userId: string;
  username: string;
  avatar: string | null;
  isCreator: boolean;
  expiresAt: number;
}

function key(): Uint8Array {
  const secret = env.sessionSecret;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET manquant ou trop court (32 caractères minimum)");
  return new TextEncoder().encode(secret);
}

export function secureCookies(): boolean {
  return env.publicUrl.startsWith("https://");
}

export function isAllowedUser(userId: string): boolean {
  if (env.creatorIds.includes(userId)) return true;
  return !!db().select({ id: botOwners.userId }).from(botOwners).where(eq(botOwners.userId, userId)).get();
}

export async function createSessionToken(user: { id: string; username: string; avatar: string | null }, ip: string | null, userAgent: string | null): Promise<{ token: string; expiresAt: number }> {
  const id = randomToken(24);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db().insert(dashboardSessions).values({ id, userId: user.id, username: user.username, avatar: user.avatar, ip, userAgent, expiresAt }).run();
  const token = await new SignJWT({ sid: id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt / 1000))
    .sign(key());
  return { token, expiresAt };
}

export async function sessionFromToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    const sid = typeof payload.sid === "string" ? payload.sid : null;
    if (!sid) return null;
    const row = db()
      .select()
      .from(dashboardSessions)
      .where(and(eq(dashboardSessions.id, sid), isNull(dashboardSessions.revokedAt), gt(dashboardSessions.expiresAt, Date.now())))
      .get();
    if (!row || !isAllowedUser(row.userId)) return null;
    return { id: row.id, userId: row.userId, username: row.username, avatar: row.avatar, isCreator: env.creatorIds.includes(row.userId), expiresAt: row.expiresAt };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return sessionFromToken(store.get(SESSION_COOKIE)?.value);
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export function revokeSession(id: string): void {
  db().update(dashboardSessions).set({ revokedAt: Date.now() }).where(eq(dashboardSessions.id, id)).run();
}

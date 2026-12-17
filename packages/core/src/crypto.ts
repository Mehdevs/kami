import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function randomToken(bytes = 18): string {
  return randomBytes(bytes).toString("base64url");
}

export function hmac(secret: string, data: string): string {
  if (!secret) throw new Error("Secret de signature manquant");
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}


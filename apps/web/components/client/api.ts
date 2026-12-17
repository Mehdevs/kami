"use client";

export interface ApiResult<T = unknown> {
  ok: boolean;
  error?: string;
  fields?: Record<string, string>;
  result?: T;
  [key: string]: unknown;
}

export async function apiPost<T = unknown>(url: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as ApiResult<T>;
    if (res.status === 401) {
      window.location.href = "/login";
      return { ok: false, error: "Session expirée" };
    }
    if (!res.ok) return { ...data, ok: false, error: data.error ?? `Erreur ${res.status}` };
    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Réseau indisponible." };
  }
}

export function actionUrl(guildId: string): string {
  return `/api/g/${guildId}/action`;
}

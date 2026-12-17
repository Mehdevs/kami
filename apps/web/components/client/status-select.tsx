"use client";

import type { ActionName } from "@kami/core/api";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { actionUrl, apiPost } from "./api";
import { toast } from "./toast";

export function StatusSelect({ guildId, action, input, field, value, options, label }: { guildId: string; action: ActionName; input: Record<string, unknown>; field: string; value: string; options: { value: string; label: string }[]; label: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [busy, setBusy] = useState(false);
  async function change(next: string) {
    const prev = current;
    setCurrent(next);
    setBusy(true);
    const res = await apiPost(actionUrl(guildId), { action, input: { ...input, [field]: next } });
    setBusy(false);
    if (!res.ok) {
      setCurrent(prev);
      return toast(res.error ?? "Échec", "error");
    }
    toast("Statut mis à jour.");
    router.refresh();
  }
  return (
    <select aria-label={label} className="input py-1 text-xs" value={current} disabled={busy} onChange={(e) => change(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

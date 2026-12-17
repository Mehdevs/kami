"use client";

import type { ActionName } from "@kami/core/api";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { actionUrl, apiPost } from "./api";
import { toast } from "./toast";

interface Props {
  guildId: string;
  action: ActionName;
  input?: Record<string, unknown>;
  label: string;
  confirm?: string;
  /** Exige de retaper ce mot pour confirmer (actions destructrices). */
  confirmWord?: string;
  tone?: "default" | "primary" | "danger" | "ghost";
  size?: "sm" | "md";
  success?: string;
  disabled?: boolean;
}

export function ActionButton({ guildId, action, input, label, confirm, confirmWord, tone = "default", size = "md", success, disabled }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function run() {
    if (confirm && !window.confirm(confirm)) return;
    if (confirmWord && window.prompt(`Tape « ${confirmWord} » pour confirmer`) !== confirmWord) return;
    setBusy(true);
    const res = await apiPost(actionUrl(guildId), { action, input: input ?? {} });
    setBusy(false);
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast(success ?? "Action effectuée.");
    startTransition(() => router.refresh());
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy || disabled}
      className={cn("btn", tone === "primary" && "btn-primary", tone === "danger" && "btn-danger", tone === "ghost" && "btn-ghost", size === "sm" && "btn-sm")}
    >
      {busy ? "…" : label}
    </button>
  );
}

export function PostButton({ url, body, label, confirm, tone = "default", size = "md", success }: { url: string; body: unknown; label: string; confirm?: string; tone?: Props["tone"]; size?: Props["size"]; success?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    const res = await apiPost(url, body);
    setBusy(false);
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast(success ?? "Enregistré.");
    router.refresh();
  }
  return (
    <button type="button" onClick={run} disabled={busy} className={cn("btn", tone === "primary" && "btn-primary", tone === "danger" && "btn-danger", tone === "ghost" && "btn-ghost", size === "sm" && "btn-sm")}>
      {busy ? "…" : label}
    </button>
  );
}

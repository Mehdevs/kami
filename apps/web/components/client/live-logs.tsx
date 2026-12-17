"use client";

import type { LiveEvent, LiveLogEvent } from "@kami/core/api";
import { useEffect, useRef, useState } from "react";
import { fmtDate } from "@/lib/format";

type Log = LiveLogEvent["log"];

function pretty(text: string): string {
  return text.replace(/<@!?(\d+)>/g, "@$1").replace(/<#(\d+)>/g, "#$1").replace(/<@&(\d+)>/g, "@&$1");
}

export function LiveLogs({ guildId }: { guildId: string }) {
  const [items, setItems] = useState<Log[]>([]);
  const [state, setState] = useState<"connecting" | "live" | "offline">("connecting");
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const es = new EventSource("/api/live");
    es.onopen = () => setState("live");
    es.onerror = () => setState("offline");
    es.addEventListener("offline", () => setState("offline"));
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data as string) as LiveEvent;
        if (ev.type === "status") return setState("live");
        if (ev.log.guildId !== guildId || pausedRef.current) return;
        setItems((list) => [ev.log, ...list].slice(0, 100));
      } catch {}
    };
    return () => es.close();
  }, [guildId]);

  return (
    <div>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${state === "live" ? "bg-emerald-400 animate-pulse" : state === "offline" ? "bg-red-400" : "bg-amber-400"}`} aria-hidden />
          {state === "live" ? "En direct" : state === "offline" ? "Bot hors ligne — reconnexion automatique" : "Connexion…"}
        </span>
        <button type="button" className="btn btn-sm" onClick={() => setPaused((p) => !p)}>
          {paused ? "Reprendre" : "Pause"}
        </button>
        {items.length ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setItems([])}>
            Vider
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">En attente d'événements…</p>
      ) : (
        <ul className="max-h-96 space-y-1 overflow-y-auto" aria-live="polite">
          {items.map((l) => (
            <li key={l.id} className="flex gap-3 rounded-md px-2 py-1 text-sm hover:bg-panel-2">
              <span className="mono shrink-0 text-xs text-muted">{fmtDate(l.createdAt).split(" ")[1]}</span>
              <span className="shrink-0 rounded bg-panel-2 px-1.5 text-xs text-accent-2">{l.category}</span>
              <span className="min-w-0 break-words">{pretty(l.summary)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

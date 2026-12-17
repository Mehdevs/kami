"use client";

import { useEffect, useState } from "react";

type ToastKind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

const EVENT = "kami-toast";

export function toast(text: string, kind: ToastKind = "success"): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { text, kind } }));
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    let seq = 0;
    const onToast = (e: Event) => {
      const { text, kind } = (e as CustomEvent<{ text: string; kind: ToastKind }>).detail;
      const id = ++seq;
      setItems((list) => [...list.slice(-4), { id, text, kind }]);
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === "error" ? 8000 : 4000);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={`pointer-events-auto w-full max-w-sm rounded-lg border px-4 py-3 text-sm shadow-lg ${
            t.kind === "error" ? "border-red-500/50 bg-red-950/90 text-red-200" : t.kind === "info" ? "border-sky-500/40 bg-sky-950/90 text-sky-100" : "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

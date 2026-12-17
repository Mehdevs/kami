import type { ReactNode } from "react";
import { cn } from "@/lib/format";

/** Logo : sceau hanko vermillon marqué du kanji 神 (kami). */
export function KamiSeal({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center rounded-[22%] bg-accent p-[3px] shadow-[0_4px_14px_-6px_rgb(210_69_45/0.8)]", className)}
      style={{ width: size, height: size }}
    >
      <span role="img" aria-label="Kami" className="grid size-full place-items-center rounded-[18%] border border-white/40 font-bold leading-none text-white" style={{ fontSize: size * 0.5 }}>
        神
      </span>
    </span>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        <div className="brush-rule mt-2" aria-hidden />
        {description ? <p className="mt-2 max-w-3xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn("card p-4 sm:p-5", className)}>
      {title || actions ? (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-line/60 pb-3">
          <div>
            {title ? <h2 className="text-lg font-bold">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export type Tone = "neutral" | "success" | "danger" | "warn" | "info" | "accent";

const toneBadge: Record<Tone, string> = {
  neutral: "border-line bg-panel-2 text-muted",
  success: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  danger: "border-red-500/50 bg-blood/30 text-red-300",
  warn: "border-amber-500/50 bg-amber-500/15 text-amber-300",
  info: "border-sky-500/60 bg-sky-500/20 text-sky-300",
  accent: "border-accent/60 bg-accent/15 text-accent-2",
};

const toneText: Record<Tone, string> = {
  neutral: "text-text",
  success: "text-emerald-300",
  danger: "text-red-300",
  warn: "text-amber-300",
  info: "text-sky-300",
  accent: "text-accent-2",
};

const toneBar: Record<Tone, string> = {
  neutral: "bg-line",
  success: "bg-emerald-500",
  danger: "bg-red-500",
  warn: "bg-amber-500",
  info: "bg-sky-400",
  accent: "bg-accent",
};

export function Stat({ label, value, hint, tone = "neutral" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="card relative overflow-hidden p-4">
      <span className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full", toneBar[tone])} aria-hidden />
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className={cn("mt-1 font-display text-3xl font-extrabold", toneText[tone])}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium", toneBadge[tone])}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
      <span className="grid size-9 place-items-center rounded-full border border-line font-display text-base text-accent-2" aria-hidden>
        空
      </span>
      {children}
    </div>
  );
}

export function Notice({ tone = "warn", children }: { tone?: Exclude<Tone, "neutral" | "accent">; children: ReactNode }) {
  return <p className={cn("mb-4 rounded-lg border px-3 py-2 text-sm", toneBadge[tone])}>{children}</p>;
}

export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="-mx-4 overflow-x-auto sm:mx-0">{children}</div>;
}

export function Mention({ id, prefix = "" }: { id: string | null | undefined; prefix?: string }) {
  if (!id) return <span className="text-muted">—</span>;
  return <span className="mono text-xs text-accent-2">{prefix}{id}</span>;
}

export function Grid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={cn("grid grid-cols-1 gap-4", c)}>{children}</div>;
}

export function JsonBlock({ value }: { value: unknown }) {
  return <pre className="mono max-h-80 overflow-auto rounded-lg border border-line/60 bg-[#171513] p-3 text-xs text-muted">{JSON.stringify(value, null, 2)}</pre>;
}

export function Pagination({ page, hasNext, makeHref }: { page: number; hasNext: boolean; makeHref: (p: number) => string }) {
  return (
    <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pagination">
      {page > 1 ? <a className="btn btn-sm" href={makeHref(page - 1)}>← Précédent</a> : <span />}
      <span className="font-display text-muted">頁 {page}</span>
      {hasNext ? <a className="btn btn-sm" href={makeHref(page + 1)}>Suivant →</a> : <span />}
    </nav>
  );
}

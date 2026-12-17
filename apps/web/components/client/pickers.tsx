"use client";

import type { ChannelMeta, MemberSummary, RoleMeta } from "@kami/core/api";
import { useEffect, useId, useRef, useState } from "react";

export interface MetaLite {
  channels: ChannelMeta[];
  roles: RoleMeta[];
}

const KIND_ICON: Record<ChannelMeta["type"], string> = {
  text: "#",
  voice: "🔊",
  category: "📁",
  forum: "💬",
  announcement: "📢",
  stage: "🎙️",
  thread: "🧵",
  other: "•",
};

export function channelLabel(meta: MetaLite | null, id: string | null | undefined): string {
  if (!id) return "—";
  const c = meta?.channels.find((x) => x.id === id);
  return c ? `${KIND_ICON[c.type]} ${c.name}` : id;
}

export function roleLabel(meta: MetaLite | null, id: string | null | undefined): string {
  if (!id) return "—";
  return meta?.roles.find((r) => r.id === id)?.name ?? id;
}

export function ChannelSelect({ meta, value, onChange, kinds, id, allowEmpty = true }: { meta: MetaLite | null; value: string | null; onChange: (v: string | null) => void; kinds?: string[]; id?: string; allowEmpty?: boolean }) {
  const list = (meta?.channels ?? []).filter((c) => !kinds || kinds.includes(c.type));
  if (!meta) return <input id={id} className="input mono" placeholder="ID du salon" value={value ?? ""} onChange={(e) => onChange(e.target.value.trim() || null)} />;
  return (
    <select id={id} className="input" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {allowEmpty ? <option value="">— Aucun —</option> : null}
      {value && !list.some((c) => c.id === value) ? <option value={value}>{value} (introuvable)</option> : null}
      {list.map((c) => (
        <option key={c.id} value={c.id}>
          {KIND_ICON[c.type]} {c.name}
        </option>
      ))}
    </select>
  );
}

export function RoleSelect({ meta, value, onChange, id, allowEmpty = true }: { meta: MetaLite | null; value: string | null; onChange: (v: string | null) => void; id?: string; allowEmpty?: boolean }) {
  if (!meta) return <input id={id} className="input mono" placeholder="ID du rôle" value={value ?? ""} onChange={(e) => onChange(e.target.value.trim() || null)} />;
  const roles = meta.roles.filter((r) => !r.managed);
  return (
    <select id={id} className="input" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {allowEmpty ? <option value="">— Aucun —</option> : null}
      {value && !roles.some((r) => r.id === value) ? <option value={value}>{value} (introuvable)</option> : null}
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          @{r.name}
          {r.dangerous ? " ⚠" : ""}
        </option>
      ))}
    </select>
  );
}

export function MultiSelect({ options, value, onChange, id }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; id?: string }) {
  const [pick, setPick] = useState("");
  const remaining = options.filter((o) => !value.includes(o.value));
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {value.length === 0 ? <span className="text-xs text-muted">Aucun</span> : null}
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel-2 px-2 py-0.5 text-xs">
            {options.find((o) => o.value === v)?.label ?? v}
            <button type="button" aria-label="Retirer" className="text-muted hover:text-red-300" onClick={() => onChange(value.filter((x) => x !== v))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <select id={id} className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Ajouter…</option>
          {remaining.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          disabled={!pick}
          onClick={() => {
            onChange([...value, pick]);
            setPick("");
          }}
        >
          Ajouter
        </button>
      </div>
    </div>
  );
}

export function channelOptions(meta: MetaLite | null, kinds?: string[]) {
  return (meta?.channels ?? []).filter((c) => !kinds || kinds.includes(c.type)).map((c) => ({ value: c.id, label: `${KIND_ICON[c.type]} ${c.name}` }));
}

export function roleOptions(meta: MetaLite | null) {
  return (meta?.roles ?? []).filter((r) => !r.managed).map((r) => ({ value: r.id, label: `@${r.name}` }));
}

export function MemberSearch({ guildId, value, onChange, id, placeholder = "Pseudo ou ID" }: { guildId: string; value: string; onChange: (id: string) => void; id?: string; placeholder?: string }) {
  const [query, setQuery] = useState(value);
  const [results, setResults] = useState<MemberSummary[]>([]);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setQuery(value), [value]);

  function search(q: string) {
    setQuery(q);
    onChange(/^\d{15,22}$/.test(q.trim()) ? q.trim() : "");
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) return setResults([]);
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/g/${guildId}/members?q=${encodeURIComponent(q.trim())}`);
      if (res.ok) {
        setResults((await res.json()) as MemberSummary[]);
        setOpen(true);
      }
    }, 300);
  }

  return (
    <div className="relative">
      <input
        id={id}
        className="input"
        value={query}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        onChange={(e) => search(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && results.length > 0 ? (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-panel-2 py-1 shadow-xl">
          {results.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-panel"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(m.id);
                  setQuery(m.id);
                  setOpen(false);
                }}
              >
                {m.avatar ? <img src={m.avatar} alt="" className="size-5 rounded-full" /> : null}
                <span>{m.displayName}</span>
                <span className="text-xs text-muted">@{m.tag}</span>
                {m.bot ? <span className="text-xs text-sky-300">BOT</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

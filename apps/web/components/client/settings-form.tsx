"use client";

import type { FieldDescriptor, SectionDescriptor } from "@kami/core/settings";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { apiPost } from "./api";
import { ChannelSelect, channelOptions, type MetaLite, MultiSelect, RoleSelect, roleOptions } from "./pickers";
import { toast } from "./toast";

type Obj = Record<string, unknown>;

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Obj)[k] : undefined), obj);
}

function setPath(obj: Obj, path: string, value: unknown): Obj {
  const keys = path.split(".");
  const clone: Obj = { ...obj };
  let cur = clone;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) cur[k] = value;
    else {
      const next = cur[k];
      cur[k] = next && typeof next === "object" && !Array.isArray(next) ? { ...(next as Obj) } : {};
      cur = cur[k] as Obj;
    }
  });
  return clone;
}

function JsonField({ id, value, onChange, onError }: { id: string; value: unknown; onChange: (v: unknown) => void; onError: (e: string | null) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  return (
    <textarea
      id={id}
      className="input mono min-h-40 text-xs"
      spellCheck={false}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        try {
          onChange(JSON.parse(e.target.value));
          onError(null);
        } catch {
          onError("JSON invalide");
        }
      }}
    />
  );
}

function Field({ f, value, set, meta, error, setLocalError }: { f: FieldDescriptor; value: unknown; set: (v: unknown) => void; meta: MetaLite | null; error?: string; setLocalError: (e: string | null) => void }) {
  const id = useId();
  const kinds = f.channelKinds as string[] | undefined;
  let control: React.ReactNode;
  switch (f.type) {
    case "boolean":
      return (
        <div className="flex items-start gap-3 py-1">
          <input id={id} type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} />
          <label htmlFor={id} className="text-sm">
            {f.label}
            {f.help ? <span className="block text-xs text-muted">{f.help}</span> : null}
            {error ? <span className="block text-xs text-red-300">{error}</span> : null}
          </label>
        </div>
      );
    case "number":
      control = <input id={id} type="number" className="input" min={f.min} max={f.max} step="any" value={value === null || value === undefined ? "" : String(value)} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))} />;
      break;
    case "text":
      control = <textarea id={id} className="input min-h-24" value={String(value ?? "")} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />;
      break;
    case "color":
      control = (
        <div className="flex gap-2">
          <input type="color" aria-label={f.label} className="h-9 w-12 cursor-pointer rounded border border-line bg-transparent" value={String(value ?? "#8b5cf6")} onChange={(e) => set(e.target.value)} />
          <input id={id} className="input mono" value={String(value ?? "")} onChange={(e) => set(e.target.value)} />
        </div>
      );
      break;
    case "select":
      control = (
        <select id={id} className="input" value={String(value ?? "")} onChange={(e) => set(e.target.value)}>
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      );
      break;
    case "channel":
      control = <ChannelSelect id={id} meta={meta} kinds={kinds} value={(value as string | null) ?? null} onChange={set} />;
      break;
    case "role":
      control = <RoleSelect id={id} meta={meta} value={(value as string | null) ?? null} onChange={set} />;
      break;
    case "channels":
      control = meta ? <MultiSelect id={id} options={channelOptions(meta, kinds)} value={(value as string[]) ?? []} onChange={set} /> : <LinesInput id={id} value={(value as string[]) ?? []} onChange={set} />;
      break;
    case "roles":
      control = meta ? <MultiSelect id={id} options={roleOptions(meta)} value={(value as string[]) ?? []} onChange={set} /> : <LinesInput id={id} value={(value as string[]) ?? []} onChange={set} />;
      break;
    case "strings":
      control = <LinesInput id={id} value={(value as string[]) ?? []} onChange={set} placeholder={f.placeholder} />;
      break;
    case "numbers":
      control = <LinesInput id={id} value={((value as number[]) ?? []).map(String)} onChange={(v) => set(v.map(Number).filter((n) => Number.isFinite(n)))} />;
      break;
    case "json":
      control = <JsonField id={id} value={value} onChange={set} onError={setLocalError} />;
      break;
    default:
      control = <input id={id} className="input" value={String(value ?? "")} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />;
  }
  return (
    <div>
      <label htmlFor={id} className="label normal-case tracking-normal text-[13px] text-text/90">{f.label}</label>
      {control}
      {f.help ? <p className="mt-1 text-xs text-muted">{f.help}</p> : null}
      {error ? <p className="mt-1 text-xs text-red-300">{error}</p> : null}
    </div>
  );
}

function LinesInput({ id, value, onChange, placeholder }: { id: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <textarea
      id={id}
      className="input min-h-20"
      placeholder={placeholder ? `${placeholder}\n(une valeur par ligne)` : "Une valeur par ligne"}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split("\n").map((l) => l.trim()).filter(Boolean));
      }}
    />
  );
}

export function SettingsForm({ guildId, descriptor, value, defaults, meta }: { guildId: string; descriptor: SectionDescriptor; value: Obj; defaults: Obj; meta: MetaLite | null }) {
  const router = useRouter();
  const [state, setState] = useState<Obj>(value);
  const [version, setVersion] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function save() {
    if (Object.keys(localErrors).length) return toast("Corrige les champs en erreur.", "error");
    setBusy(true);
    const res = await apiPost(`/api/g/${guildId}/settings`, { section: descriptor.id, value: state });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.fields ?? {});
      return toast(res.error ?? "Échec", "error");
    }
    setErrors({});
    setDirty(false);
    toast(res.live === false ? "Enregistré. Le bot hors ligne l'appliquera au démarrage." : "Réglages enregistrés et appliqués.");
    router.refresh();
  }

  return (
    <div>
      <div key={version} className="grid gap-4 md:grid-cols-2">
        {descriptor.fields.map((f) => (
          <div key={f.path} className={f.type === "text" || f.type === "json" || f.type === "strings" ? "md:col-span-2" : undefined}>
            <Field
              f={f}
              value={getPath(state, f.path)}
              meta={meta}
              error={errors[f.path] ?? localErrors[f.path]}
              setLocalError={(e) => setLocalErrors((m) => {
                const n = { ...m };
                if (e) n[f.path] = e;
                else delete n[f.path];
                return n;
              })}
              set={(v) => {
                setState((s) => setPath(s, f.path, v));
                setDirty(true);
              }}
            />
          </div>
        ))}
      </div>
      <div className="sticky bottom-4 mt-6 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!window.confirm("Remettre cette section aux valeurs par défaut ? (Il faudra enregistrer.)")) return;
            setState(defaults);
            setVersion((v) => v + 1);
            setLocalErrors({});
            setDirty(true);
          }}
        >
          Valeurs par défaut
        </button>
        <button type="button" className="btn btn-primary shadow-lg" disabled={busy || !dirty} onClick={save}>
          {busy ? "Enregistrement…" : dirty ? "Enregistrer" : "Aucune modification"}
        </button>
      </div>
    </div>
  );
}

"use client";

import type { ActionName } from "@kami/core/api";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { parseDurationInput } from "@/lib/format";
import { actionUrl, apiPost } from "./api";
import { ChannelSelect, MemberSearch, type MetaLite, RoleSelect } from "./pickers";
import { toast } from "./toast";

export type FieldKind = "text" | "textarea" | "number" | "duration" | "datetime" | "checkbox" | "member" | "channel" | "role" | "select" | "lines" | "password";

export interface FormField {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: { value: string; label: string }[];
  numeric?: boolean;
  channelKinds?: string[];
  defaultValue?: string | number | boolean | string[];
  min?: number;
  max?: number;
  wide?: boolean;
}

type Values = Record<string, string | boolean>;

function initial(fields: FormField[]): Values {
  const out: Values = {};
  for (const f of fields) {
    const d = f.defaultValue;
    if (f.kind === "checkbox") out[f.name] = Boolean(d);
    else if (Array.isArray(d)) out[f.name] = d.join("\n");
    else if (f.kind === "datetime" && typeof d === "number") out[f.name] = toLocalInput(d);
    else out[f.name] = d === undefined || d === null ? "" : String(d);
  }
  return out;
}

export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function setDeep(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let cur = obj;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) cur[k] = value;
    else cur = (cur[k] ??= {}) as Record<string, unknown>;
  });
}

export function buildPayload(fields: FormField[], values: Values): { payload: Record<string, unknown>; errors: Record<string, string> } {
  const payload: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = values[f.name];
    if (f.kind === "checkbox") {
      setDeep(payload, f.name, Boolean(raw));
      continue;
    }
    const text = String(raw ?? "").trim();
    if (!text) {
      if (f.required) errors[f.name] = "Champ obligatoire";
      continue;
    }
    switch (f.kind) {
      case "number": {
        const n = Number(text.replace(",", "."));
        if (!Number.isFinite(n)) errors[f.name] = "Nombre invalide";
        else setDeep(payload, f.name, n);
        break;
      }
      case "duration": {
        const ms = parseDurationInput(text);
        if (ms === null) errors[f.name] = "Durée invalide (ex : 30m, 2h, 7d)";
        else setDeep(payload, f.name, ms);
        break;
      }
      case "datetime": {
        const ms = new Date(text).getTime();
        if (!Number.isFinite(ms)) errors[f.name] = "Date invalide";
        else setDeep(payload, f.name, ms);
        break;
      }
      case "lines":
        setDeep(payload, f.name, text.split("\n").map((l) => l.trim()).filter(Boolean));
        break;
      case "select":
        setDeep(payload, f.name, f.numeric ? Number(text) : text);
        break;
      default:
        setDeep(payload, f.name, text);
    }
  }
  return { payload, errors };
}

interface Props {
  guildId: string;
  fields: FormField[];
  meta?: MetaLite | null;
  action?: ActionName;
  url?: string;
  extra?: Record<string, unknown>;
  submitLabel?: string;
  success?: string;
  danger?: boolean;
  confirm?: string;
  reset?: boolean;
  onDone?: (result: unknown) => void;
}

export function ActionForm({ guildId, fields, meta = null, action, url, extra, submitLabel = "Valider", success, danger, confirm, reset = true, onDone }: Props) {
  const router = useRouter();
  const formId = useId();
  const [values, setValues] = useState<Values>(() => initial(fields));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (name: string, v: string | boolean) => setValues((s) => ({ ...s, [name]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { payload, errors: local } = buildPayload(fields, values);
    setErrors(local);
    if (Object.keys(local).length) return;
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    const body = action ? { action, input: { ...extra, ...payload } } : { ...extra, ...payload };
    const res = await apiPost(url ?? actionUrl(guildId), body);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.fields ?? {});
      return toast(res.error ?? "Échec", "error");
    }
    toast(success ?? "Effectué.");
    if (reset) setValues(initial(fields));
    onDone?.(res.result ?? res);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
      {fields.map((f) => {
        const id = `${formId}-${f.name}`;
        const v = values[f.name];
        const err = errors[f.name];
        const wide = f.wide || f.kind === "textarea" || f.kind === "lines";
        return (
          <div key={f.name} className={wide ? "sm:col-span-2" : undefined}>
            {f.kind === "checkbox" ? (
              <label htmlFor={id} className="flex cursor-pointer items-center gap-2 pt-5 text-sm">
                <input id={id} type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={Boolean(v)} onChange={(e) => set(f.name, e.target.checked)} />
                {f.label}
              </label>
            ) : (
              <>
                <label htmlFor={id} className="label">
                  {f.label}
                  {f.required ? <span className="text-red-400"> *</span> : null}
                </label>
                {f.kind === "textarea" || f.kind === "lines" ? (
                  <textarea id={id} className="input min-h-24" placeholder={f.placeholder} value={String(v)} onChange={(e) => set(f.name, e.target.value)} />
                ) : f.kind === "member" ? (
                  <MemberSearch id={id} guildId={guildId} value={String(v)} onChange={(x) => set(f.name, x)} />
                ) : f.kind === "channel" ? (
                  <ChannelSelect id={id} meta={meta} kinds={f.channelKinds} value={String(v) || null} onChange={(x) => set(f.name, x ?? "")} />
                ) : f.kind === "role" ? (
                  <RoleSelect id={id} meta={meta} value={String(v) || null} onChange={(x) => set(f.name, x ?? "")} />
                ) : f.kind === "select" ? (
                  <select id={id} className="input" value={String(v)} onChange={(e) => set(f.name, e.target.value)}>
                    {!f.required ? <option value="">—</option> : null}
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    className="input"
                    type={f.kind === "number" ? "number" : f.kind === "datetime" ? "datetime-local" : f.kind === "password" ? "password" : "text"}
                    min={f.min}
                    max={f.max}
                    placeholder={f.placeholder ?? (f.kind === "duration" ? "30m, 2h, 7d…" : undefined)}
                    value={String(v)}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                )}
              </>
            )}
            {f.help ? <p className="mt-1 text-xs text-muted">{f.help}</p> : null}
            {err ? <p className="mt-1 text-xs text-red-300">{err}</p> : null}
          </div>
        );
      })}
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className={`btn ${danger ? "btn-danger" : "btn-primary"}`}>
          {busy ? "…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

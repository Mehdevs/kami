"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { actionUrl, apiPost } from "./api";
import { ChannelSelect, type MetaLite, RoleSelect } from "./pickers";
import { toast } from "./toast";

interface Option {
  roleId: string;
  label: string;
  emoji?: string;
  description?: string;
}

export interface RolemenuData {
  id?: number;
  channelId: string;
  mode: "buttons" | "select" | "reactions";
  title: string;
  description: string;
  options: Option[];
  maxValues: number;
  exclusive: boolean;
  messageId?: string | null;
}

const EMPTY: RolemenuData = { channelId: "", mode: "buttons", title: "", description: "", options: [], maxValues: 25, exclusive: false };

export function RolemenuEditor({ guildId, meta, menus }: { guildId: string; meta: MetaLite | null; menus: RolemenuData[] }) {
  const router = useRouter();
  const [m, setM] = useState<RolemenuData>(EMPTY);
  const [busy, setBusy] = useState(false);
  const url = `/api/g/${guildId}/rolemenus`;
  const roleName = (id: string) => meta?.roles.find((r) => r.id === id)?.name ?? id;

  async function save(publish: boolean) {
    if (!m.channelId || !m.title || m.options.length === 0) return toast("Salon, titre et au moins une option sont requis.", "error");
    if (m.options.some((o) => !o.roleId || !o.label)) return toast("Chaque option doit avoir un rôle et un libellé.", "error");
    setBusy(true);
    const res = await apiPost<{ id: number }>(url, { op: m.id ? "update" : "create", ...(m.id ? { id: m.id } : {}), ...m, description: m.description || undefined, options: m.options.map((o) => ({ ...o, emoji: o.emoji || undefined, description: o.description || undefined })) });
    if (!res.ok) {
      setBusy(false);
      return toast(res.error ?? "Échec", "error");
    }
    const id = res.result?.id ?? m.id;
    if (publish && id) {
      const pub = await apiPost(actionUrl(guildId), { action: "rolemenu.publish", input: { rolemenuId: id } });
      setBusy(false);
      if (!pub.ok) return toast(`Enregistré, mais publication impossible : ${pub.error}`, "error");
      toast("Rolemenu publié.");
    } else {
      setBusy(false);
      toast("Rolemenu enregistré.");
    }
    setM(EMPTY);
    router.refresh();
  }

  async function remove(id: number) {
    if (!window.confirm("Supprimer ce rolemenu ? (Le message Discord n'est pas supprimé.)")) return;
    const res = await apiPost(url, { op: "delete", id });
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast("Supprimé.");
    router.refresh();
  }

  async function publish(id: number) {
    const res = await apiPost(actionUrl(guildId), { action: "rolemenu.publish", input: { rolemenuId: id } });
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast("Rolemenu publié.");
    router.refresh();
  }

  const setOpt = (i: number, p: Partial<Option>) => setM((s) => ({ ...s, options: s.options.map((o, j) => (j === i ? { ...o, ...p } : o)) }));

  return (
    <div className="space-y-6">
      {menus.length ? (
        <ul className="divide-y divide-line/60">
          {menus.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                <strong>{x.title}</strong> <span className="text-muted">— {x.mode}, {x.options.length} rôle(s){x.messageId ? ", publié" : ", non publié"}</span>
              </span>
              <span className="flex gap-1">
                <button type="button" className="btn btn-sm" onClick={() => setM({ ...EMPTY, ...x, description: x.description ?? "" })}>Modifier</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => publish(x.id!)}>{x.messageId ? "Republier" : "Publier"}</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(x.id!)}>Supprimer</button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="rounded-lg border border-line p-4">
        <h3 className="mb-3 text-sm font-medium">{m.id ? `Modifier « ${m.title} »` : "Nouveau rolemenu"}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="rm-channel">Salon</label>
            <ChannelSelect id="rm-channel" meta={meta} kinds={["text", "announcement"]} value={m.channelId || null} onChange={(v) => setM({ ...m, channelId: v ?? "" })} />
          </div>
          <div>
            <label className="label" htmlFor="rm-mode">Type</label>
            <select id="rm-mode" className="input" value={m.mode} onChange={(e) => setM({ ...m, mode: e.target.value as RolemenuData["mode"] })}>
              <option value="buttons">Boutons</option>
              <option value="select">Menu déroulant</option>
              <option value="reactions">Réactions</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="rm-title">Titre</label>
            <input id="rm-title" className="input" value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} />
          </div>
          <div className="flex items-end gap-4">
            <label className="text-xs text-muted">Choix max<input type="number" min={1} max={25} className="input mt-1 w-24" value={m.maxValues} onChange={(e) => setM({ ...m, maxValues: Math.min(25, Math.max(1, Number(e.target.value) || 1)) })} /></label>
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={m.exclusive} onChange={(e) => setM({ ...m, exclusive: e.target.checked })} /> Un seul rôle à la fois</label>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="rm-desc">Description</label>
            <textarea id="rm-desc" className="input min-h-16" value={m.description} onChange={(e) => setM({ ...m, description: e.target.value })} />
          </div>
        </div>
        <h4 className="mb-2 mt-4 text-xs uppercase tracking-wide text-muted">Options ({m.options.length}/25)</h4>
        <div className="space-y-2">
          {m.options.map((o, i) => (
            <div key={i} className="grid gap-2 rounded-lg bg-panel-2/50 p-2 sm:grid-cols-[1fr_1fr_6rem_1fr_auto]">
              <RoleSelect meta={meta} value={o.roleId || null} onChange={(v) => setOpt(i, { roleId: v ?? "", label: o.label || (v ? roleName(v) : "") })} />
              <input aria-label="Libellé" className="input" placeholder="Libellé" value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} />
              <input aria-label="Emoji" className="input" placeholder="Emoji" value={o.emoji ?? ""} onChange={(e) => setOpt(i, { emoji: e.target.value })} />
              <input aria-label="Description" className="input" placeholder="Description" value={o.description ?? ""} onChange={(e) => setOpt(i, { description: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" aria-label="Retirer l'option" onClick={() => setM({ ...m, options: m.options.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" disabled={m.options.length >= 25} onClick={() => setM({ ...m, options: [...m.options, { roleId: "", label: "" }] })}>+ Option</button>
          <span className="flex-1" />
          {m.id ? <button type="button" className="btn btn-ghost" onClick={() => setM(EMPTY)}>Annuler</button> : null}
          <button type="button" className="btn" disabled={busy} onClick={() => save(false)}>Enregistrer</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(true)}>Enregistrer et publier</button>
        </div>
      </div>
    </div>
  );
}

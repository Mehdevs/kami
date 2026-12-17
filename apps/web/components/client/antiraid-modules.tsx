"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiPost } from "./api";
import { toast } from "./toast";

interface ModuleConf {
  enabled: boolean;
  punishment: "default" | "derank" | "kick" | "ban";
  bypassWhitelist: boolean;
  limit: number;
  windowSec: number;
}

export interface ModuleInfo {
  id: string;
  label: string;
  help: string;
  hasLimit: boolean;
  hasWindow: boolean;
}

export function AntiraidModules({ guildId, modules, value }: { guildId: string; modules: ModuleInfo[]; value: Record<string, unknown> & { modules: Record<string, ModuleConf> } }) {
  const router = useRouter();
  const [conf, setConf] = useState<Record<string, ModuleConf>>(value.modules);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  function patch(id: string, p: Partial<ModuleConf>) {
    setConf((c) => ({ ...c, [id]: { ...c[id]!, ...p } }));
    setDirty(true);
  }

  async function save() {
    setBusy(true);
    const res = await apiPost(`/api/g/${guildId}/settings`, { section: "antiraid", value: { ...value, level: "custom", modules: conf } });
    setBusy(false);
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast(res.live === false ? "Enregistré (le bot appliquera au prochain démarrage)." : "Modules anti-raid enregistrés.");
    setDirty(false);
    router.refresh();
  }

  return (
    <div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {modules.map((m) => {
          const c = conf[m.id];
          if (!c) return null;
          return (
            <div key={m.id} className={`rounded-xl border p-3 transition ${c.enabled ? "border-accent/50 bg-accent/5" : "border-line bg-panel-2/40"}`}>
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <span>
                  <span className="block text-sm font-medium">{m.label}</span>
                  <span className="block text-xs text-muted">{m.help}</span>
                </span>
                <input type="checkbox" className="mt-1 size-4 accent-[var(--color-accent)]" checked={c.enabled} onChange={(e) => patch(m.id, { enabled: e.target.checked })} aria-label={`Activer ${m.label}`} />
              </label>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="col-span-2 text-xs text-muted">
                  Sanction
                  <select className="input mt-1" value={c.punishment} onChange={(e) => patch(m.id, { punishment: e.target.value as ModuleConf["punishment"] })}>
                    <option value="default">Par défaut</option>
                    <option value="derank">Derank</option>
                    <option value="kick">Expulsion</option>
                    <option value="ban">Bannissement</option>
                  </select>
                </label>
                {m.hasLimit ? (
                  <label className="text-xs text-muted">
                    Seuil
                    <input type="number" min={1} className="input mt-1" value={c.limit} onChange={(e) => patch(m.id, { limit: Math.max(1, Number(e.target.value) || 1) })} />
                  </label>
                ) : null}
                {m.hasWindow ? (
                  <label className="text-xs text-muted">
                    Fenêtre (s)
                    <input type="number" min={1} className="input mt-1" value={c.windowSec} onChange={(e) => patch(m.id, { windowSec: Math.max(1, Number(e.target.value) || 1) })} />
                  </label>
                ) : null}
                <label className="col-span-2 flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" checked={c.bypassWhitelist} onChange={(e) => patch(m.id, { bypassWhitelist: e.target.checked })} />
                  La whitelist est exemptée
                </label>
              </div>
            </div>
          );
        })}
      </div>
      <div className="sticky bottom-4 mt-4 flex justify-end">
        <button type="button" className="btn btn-primary shadow-lg" disabled={!dirty || busy} onClick={save}>
          {busy ? "Enregistrement…" : dirty ? "Enregistrer les modules" : "Aucune modification"}
        </button>
      </div>
    </div>
  );
}

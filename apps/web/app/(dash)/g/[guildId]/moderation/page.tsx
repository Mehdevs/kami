import { blacklist, blacklistRank, botOwners, permRoles, publicChannels, sanctions, type SanctionType, whitelist } from "@kami/core/db";
import { env } from "@kami/core";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { ActionButton, PostButton } from "@/components/client/action-button";
import { ActionForm } from "@/components/client/action-form";
import { Badge, Card, Empty, Mention, PageHeader, Pagination, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { fmtDate, fmtDuration } from "@/lib/format";
import { channelName, loadMeta, roleName } from "@/lib/meta";
import { getSession } from "@/lib/session";

const TYPES: SanctionType[] = ["warn", "timeout", "mute", "unmute", "kick", "ban", "tempban", "unban", "derank", "blacklist"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const PAGE = 40;

function UserList({ title, description, ids, removeBody, url, addField }: {
  title: string;
  description: string;
  ids: { id: string; note?: string | null; at?: number }[];
  url: string;
  removeBody: (id: string) => unknown;
  addField?: React.ReactNode;
}) {
  return (
    <Card title={title} description={description}>
      {ids.length === 0 ? (
        <Empty>Vide.</Empty>
      ) : (
        <ul className="divide-y divide-line/60">
          {ids.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <Mention id={r.id} />
                {r.note ? <span className="ml-2 text-muted">— {r.note}</span> : null}
                {r.at ? <span className="ml-2 text-xs text-muted">{fmtDate(r.at)}</span> : null}
              </span>
              <PostButton url={url} body={removeBody(r.id)} label="Retirer" size="sm" tone="danger" confirm="Confirmer le retrait ?" />
            </li>
          ))}
        </ul>
      )}
      {addField ? <div className="mt-4 border-t border-line pt-4">{addField}</div> : null}
    </Card>
  );
}

export default async function ModerationPage({ params, searchParams }: { params: Promise<{ guildId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { guildId } = await params;
  const sp = await searchParams;
  const session = await getSession();
  const { meta, lite } = await loadMeta(guildId);
  const d = db();
  const listUrl = `/api/g/${guildId}/lists`;

  const fUser = one(sp.user);
  const fType = one(sp.type);
  const fActive = one(sp.active);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const where: SQL[] = [eq(sanctions.guildId, guildId)];
  if (/^\d+$/.test(fUser)) where.push(eq(sanctions.userId, fUser));
  if ((TYPES as string[]).includes(fType)) where.push(eq(sanctions.type, fType as SanctionType));
  if (fActive === "1") where.push(eq(sanctions.active, true));
  const rows = d.select().from(sanctions).where(and(...where)).orderBy(desc(sanctions.createdAt)).limit(PAGE + 1).offset((page - 1) * PAGE).all();

  const owners = d.select().from(botOwners).all();
  const wl = d.select().from(whitelist).where(eq(whitelist.guildId, guildId)).all();
  const bl = d.select().from(blacklist).orderBy(desc(blacklist.createdAt)).all();
  const blr = d.select().from(blacklistRank).all();
  const perms = d.select().from(permRoles).where(eq(permRoles.guildId, guildId)).all();
  const publics = d.select().from(publicChannels).where(eq(publicChannels.guildId, guildId)).all();

  const memberField = (name = "userId", label = "Membre") => ({ name, label, kind: "member" as const, required: true });
  const reason = { name: "reason", label: "Raison", kind: "text" as const, wide: true };

  return (
    <>
      <PageHeader title="Modération" description="Sanctions, actions rapides et listes d'accès (owners, whitelist, blacklist, permissions de rôles)." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Bannir" description="Durée facultative : vide = définitif, sinon tempban.">
          <ActionForm guildId={guildId} action="mod.ban" submitLabel="Bannir" danger success="Membre banni." confirm="Bannir ce membre ?"
            fields={[memberField(), { name: "durationMs", label: "Durée", kind: "duration" }, { name: "deleteMessageSeconds", label: "Supprimer ses messages", kind: "select", numeric: true, options: [{ value: "0", label: "Aucun" }, { value: "3600", label: "1 h" }, { value: "86400", label: "24 h" }, { value: "604800", label: "7 jours" }] }, reason]} />
        </Card>
        <Card title="Exclure temporairement (timeout)">
          <ActionForm guildId={guildId} action="mod.timeout" submitLabel="Exclure" success="Exclusion appliquée."
            fields={[memberField(), { name: "durationMs", label: "Durée (max 28 j)", kind: "duration", required: true }, reason]} />
        </Card>
        <Card title="Avertir">
          <ActionForm guildId={guildId} action="mod.warn" submitLabel="Avertir" success="Avertissement donné."
            fields={[memberField(), { ...reason, required: true }]} />
        </Card>
        <Card title="Expulser, derank, lever un timeout, débannir">
          <div className="space-y-5">
            <ActionForm guildId={guildId} action="mod.kick" submitLabel="Expulser" danger confirm="Expulser ce membre ?" success="Membre expulsé." fields={[memberField(), reason]} />
            <ActionForm guildId={guildId} action="mod.derank" submitLabel="Retirer tous ses rôles" danger confirm="Retirer tous les rôles de ce membre ?" success="Membre derank." fields={[memberField()]} />
            <ActionForm guildId={guildId} action="mod.untimeout" submitLabel="Lever le timeout" success="Timeout levé." fields={[memberField()]} />
            <ActionForm guildId={guildId} action="mod.unban" submitLabel="Débannir" success="Membre débanni."
              fields={[{ name: "userId", label: "ID de l'utilisateur banni", kind: "text", required: true, placeholder: "123456789012345678" }, reason]} />
          </div>
        </Card>
      </div>

      <Card title="Sanctions" className="mt-4">
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="user">Membre (ID)</label>
            <input id="user" name="user" defaultValue={fUser} className="input mono" />
          </div>
          <div>
            <label className="label" htmlFor="type">Type</label>
            <select id="type" name="type" defaultValue={fType} className="input">
              <option value="">Tous</option>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="active" value="1" defaultChecked={fActive === "1"} /> Actives seulement</label>
          <button className="btn btn-primary" type="submit">Filtrer</button>
        </form>
        {rows.length === 0 ? <Empty>Aucune sanction.</Empty> : (
          <TableWrap>
            <table className="table">
              <thead><tr><th>#</th><th>Date</th><th>Type</th><th>Membre</th><th>Modérateur</th><th>Raison</th><th>Durée</th><th /></tr></thead>
              <tbody>
                {rows.slice(0, PAGE).map((s) => (
                  <tr key={s.id}>
                    <td className="text-xs text-muted">{s.id}</td>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(s.createdAt)}</td>
                    <td><Badge tone={s.type === "ban" || s.type === "tempban" || s.type === "blacklist" ? "danger" : s.type === "warn" ? "warn" : "neutral"}>{s.type}</Badge> {s.active ? null : <Badge>révoquée</Badge>}</td>
                    <td><Mention id={s.userId} /></td>
                    <td><Mention id={s.moderatorId} /><div className="text-xs text-muted">{s.source}</div></td>
                    <td className="max-w-xs break-words text-sm">{s.reason ?? "—"}</td>
                    <td className="text-xs">{fmtDuration(s.durationMs)}{s.expiresAt ? <div className="text-muted">→ {fmtDate(s.expiresAt)}</div> : null}</td>
                    <td>{s.active ? <ActionButton guildId={guildId} action="mod.revokeSanction" input={{ sanctionId: s.id }} label="Révoquer" size="sm" confirm={`Révoquer la sanction #${s.id} ?`} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <Pagination page={page} hasNext={rows.length > PAGE} makeHref={(p) => `?${new URLSearchParams({ user: fUser, type: fType, active: fActive, page: String(p) })}`} />
      </Card>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Accès et listes</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <UserList title="👑 Owners du bot" description={`Accès total au bot et au dashboard. Créateur(s) défini(s) dans .env : ${env.creatorIds.join(", ") || "aucun"}.`}
          ids={owners.map((o) => ({ id: o.userId, at: o.createdAt }))} url={listUrl} removeBody={(id) => ({ list: "owner", op: "remove", userId: id })}
          addField={session?.isCreator ? <ActionForm guildId={guildId} url={listUrl} extra={{ list: "owner", op: "add" }} submitLabel="Ajouter un owner" fields={[memberField()]} /> : <p className="text-xs text-muted">Seul le créateur peut ajouter des owners.</p>} />
        <UserList title="🛡️ Whitelist" description="Exemptée de l'anti-raid sur ce serveur (aucune permission sur le bot)."
          ids={wl.map((w) => ({ id: w.userId, at: w.createdAt }))} url={listUrl} removeBody={(id) => ({ list: "wl", op: "remove", userId: id })}
          addField={<ActionForm guildId={guildId} url={listUrl} extra={{ list: "wl", op: "add" }} submitLabel="Ajouter à la whitelist" fields={[memberField()]} />} />
        <Card title="⛔ Blacklist globale" description="Bannie de tous les serveurs du bot et re-bannie automatiquement en cas de débannissement.">
          {bl.length === 0 ? <Empty>Vide.</Empty> : (
            <ul className="divide-y divide-line/60">
              {bl.map((b) => (
                <li key={b.userId} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span><Mention id={b.userId} /> <span className="text-muted">— {b.reason ?? "sans raison"}</span></span>
                  <ActionButton guildId={guildId} action="bl.remove" input={{ userId: b.userId }} label="Retirer" size="sm" tone="danger" confirm="Retirer de la blacklist et débannir partout ?" />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-line pt-4">
            <ActionForm guildId={guildId} action="bl.add" submitLabel="Blacklister" danger confirm="Blacklister et bannir de tous les serveurs ?"
              fields={[{ name: "userId", label: "ID de l'utilisateur", kind: "member", required: true }, reason]} />
          </div>
        </Card>
        <UserList title="🚫 Blacklist rank" description="Ces utilisateurs ne peuvent obtenir aucun rôle."
          ids={blr.map((b) => ({ id: b.userId, at: b.createdAt }))} url={listUrl} removeBody={(id) => ({ list: "blrank", op: "remove", userId: id })}
          addField={<ActionForm guildId={guildId} url={listUrl} extra={{ list: "blrank", op: "add" }} submitLabel="Ajouter" fields={[memberField()]} />} />
        <Card title="🔐 Permissions de rôles" description="mods < admin < owner. giveaway donne accès aux commandes de giveaway.">
          {perms.length === 0 ? <Empty>Aucun rôle n'a de permission sur le bot.</Empty> : (
            <ul className="divide-y divide-line/60">
              {perms.map((p) => (
                <li key={`${p.roleId}-${p.perm}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span>{roleName(meta, p.roleId)} <Badge tone="accent">{p.perm}</Badge></span>
                  <PostButton url={listUrl} body={{ list: "perm", op: "remove", roleId: p.roleId, perm: p.perm }} label="Retirer" size="sm" tone="danger" />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-line pt-4">
            <ActionForm guildId={guildId} meta={lite} url={listUrl} extra={{ list: "perm", op: "add" }} submitLabel="Donner la permission"
              fields={[{ name: "roleId", label: "Rôle", kind: "role", required: true }, { name: "perm", label: "Permission", kind: "select", required: true, defaultValue: "mods", options: ["mods", "admin", "owner", "giveaway"].map((v) => ({ value: v, label: v })) }]} />
          </div>
        </Card>
        <Card title="💬 Salons publics" description="Salons où les commandes publiques sont autorisées. Aucun = partout.">
          {publics.length === 0 ? <Empty>Aucun : commandes publiques autorisées partout.</Empty> : (
            <ul className="divide-y divide-line/60">
              {publics.map((p) => (
                <li key={p.channelId} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span>{channelName(meta, p.channelId)}</span>
                  <PostButton url={listUrl} body={{ list: "public", op: "remove", channelId: p.channelId }} label="Retirer" size="sm" tone="danger" />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-line pt-4">
            <ActionForm guildId={guildId} meta={lite} url={listUrl} extra={{ list: "public", op: "add" }} submitLabel="Ajouter" fields={[{ name: "channelId", label: "Salon", kind: "channel", required: true, channelKinds: ["text", "announcement"] }]} />
          </div>
        </Card>
      </div>
    </>
  );
}

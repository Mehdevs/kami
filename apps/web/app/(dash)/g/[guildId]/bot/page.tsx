import { dashboardAudit, dashboardSessions, kv } from "@kami/core/db";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { ActionButton, PostButton } from "@/components/client/action-button";
import { ActionForm } from "@/components/client/action-form";
import { Badge, Card, Empty, JsonBlock, Mention, PageHeader, Stat, Grid, TableWrap } from "@/components/ui";
import { getBotStatus } from "@/lib/bot";
import { db } from "@/lib/db";
import { fmtDate, fmtDuration } from "@/lib/format";
import { getSession } from "@/lib/session";

interface Presence {
  status: string;
  activityType: string;
  activityText: string;
}

export default async function BotPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const d = db();
  const session = await getSession();
  const status = await getBotStatus();
  const presence = (d.select().from(kv).where(eq(kv.key, "presence")).get()?.value as Presence | undefined) ?? { status: "online", activityType: "watching", activityText: "le dojo" };
  const sessions = d
    .select()
    .from(dashboardSessions)
    .where(and(isNull(dashboardSessions.revokedAt), gt(dashboardSessions.expiresAt, Date.now())))
    .orderBy(desc(dashboardSessions.createdAt))
    .all()
    .filter((s) => session?.isCreator || s.userId === session?.userId);
  const audit = d.select().from(dashboardAudit).orderBy(desc(dashboardAudit.createdAt)).limit(150).all();

  return (
    <>
      <PageHeader title="Bot & accès" description="Profil et statut de Kami, sessions du dashboard et journal des actions effectuées depuis le dashboard." />
      <Grid>
        <Stat label="Compte" value={status?.user?.tag ?? "—"} hint={status?.user?.id} />
        <Stat label="Ping" value={status ? `${status.pingMs} ms` : "—"} tone={status ? "success" : "danger"} />
        <Stat label="En ligne depuis" value={status ? fmtDuration(status.uptimeMs) : "—"} />
        <Stat label="Serveurs" value={status?.guilds.length ?? "—"} hint={status ? `${status.memoryMb} Mo · v${status.version}` : undefined} />
      </Grid>

      <Card
        title="Setup automatique"
        description="Kami analyse le serveur, réutilise les salons et rôles existants, crée ce qui manque (catégorie de logs) et remplit tous les réglages. Les réglages déjà renseignés ne sont pas écrasés, sauf avec « Tout reconfigurer »."
        className="mt-4"
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton guildId={guildId} action="setup.run" input={{ force: false, create: true }} label="Lancer le setup" success="Setup terminé : détails dans les logs du bot." confirm="Lancer le setup automatique sur ce serveur ?" />
            <ActionButton guildId={guildId} action="setup.run" input={{ force: true, create: true }} label="Tout reconfigurer" tone="danger" success="Reconfiguration terminée." confirmWord="SETUP" />
          </div>
        }
      >
        <p className="text-sm text-zinc-400">Équivalent de la commande <code>+setup</code> sur Discord.</p>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Statut et activité">
          <ActionForm guildId={guildId} action="bot.setPresence" submitLabel="Appliquer" success="Statut mis à jour." reset={false}
            fields={[
              { name: "status", label: "Statut", kind: "select", required: true, defaultValue: presence.status, options: [{ value: "online", label: "En ligne" }, { value: "idle", label: "Inactif" }, { value: "dnd", label: "Ne pas déranger" }, { value: "invisible", label: "Invisible" }] },
              { name: "activityType", label: "Activité", kind: "select", required: true, defaultValue: presence.activityType, options: [{ value: "playing", label: "Joue à" }, { value: "watching", label: "Regarde" }, { value: "listening", label: "Écoute" }, { value: "competing", label: "Participe à" }, { value: "custom", label: "Statut personnalisé" }, { value: "none", label: "Aucune" }] },
              { name: "activityText", label: "Texte", kind: "text", defaultValue: presence.activityText, wide: true },
            ]} />
        </Card>
        <Card title="Profil" description="Discord limite les changements de nom à 2 par heure.">
          <ActionForm guildId={guildId} action="bot.setProfile" submitLabel="Mettre à jour" success="Profil mis à jour."
            fields={[
              { name: "username", label: "Nom", kind: "text", placeholder: status?.user?.tag.split("#")[0] },
              { name: "avatarUrl", label: "URL de l'avatar", kind: "text", placeholder: "https://…png" },
            ]} />
        </Card>
      </div>

      <Card title="Sessions actives du dashboard" className="mt-4" actions={<PostButton url="/api/sessions" body={{ op: "revokeOthers" }} label="Déconnecter mes autres sessions" size="sm" confirm="Déconnecter toutes tes autres sessions ?" />}>
        {sessions.length === 0 ? <Empty>Aucune session.</Empty> : (
          <TableWrap>
            <table className="table">
              <thead><tr><th>Utilisateur</th><th>Ouverte</th><th>Expire</th><th>IP / appareil</th><th /></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{s.username} <Mention id={s.userId} />{s.id === session?.id ? <> <Badge tone="accent">cette session</Badge></> : null}</td>
                    <td className="text-xs text-muted">{fmtDate(s.createdAt)}</td>
                    <td className="text-xs text-muted">{fmtDate(s.expiresAt)}</td>
                    <td className="max-w-64 truncate text-xs" title={s.userAgent ?? ""}>{s.ip ?? "—"}<div className="truncate text-muted">{s.userAgent ?? ""}</div></td>
                    <td>{s.id !== session?.id ? <PostButton url="/api/sessions" body={{ op: "revoke", id: s.id }} label="Révoquer" size="sm" tone="danger" /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Card title="Journal du dashboard" className="mt-4" description="Connexions, réglages, actions et modifications de listes.">
        {audit.length === 0 ? <Empty>Rien pour l'instant.</Empty> : (
          <TableWrap>
            <table className="table">
              <thead><tr><th>Date</th><th>Utilisateur</th><th>Action</th><th>Détails</th></tr></thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(a.createdAt)}</td>
                    <td><Mention id={a.userId} /><div className="text-xs text-muted">{a.ip ?? ""}</div></td>
                    <td className="mono text-xs">{a.action}</td>
                    <td>{a.details ? <details><summary className="cursor-pointer text-xs text-muted">voir</summary><JsonBlock value={a.details} /></details> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </>
  );
}

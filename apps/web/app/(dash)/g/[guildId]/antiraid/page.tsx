import { raidEvents } from "@kami/core/db";
import { ANTIRAID_MODULE_IDS, ANTIRAID_MODULES } from "@kami/core/settings";
import { desc, eq } from "drizzle-orm";
import { ActionButton } from "@/components/client/action-button";
import { AntiraidModules, type ModuleInfo } from "@/components/client/antiraid-modules";
import { Badge, Card, Empty, Grid, JsonBlock, Mention, PageHeader, Stat, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { readSettings } from "@/lib/settings";

const LEVELS = { off: "Off", on: "On", max: "Max", custom: "Personnalisé" } as const;

export default async function AntiraidPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const s = readSettings(guildId).antiraid;
  const events = db().select().from(raidEvents).where(eq(raidEvents.guildId, guildId)).orderBy(desc(raidEvents.createdAt)).limit(100).all();
  const modules: ModuleInfo[] = ANTIRAID_MODULE_IDS.map((id) => {
    const m = ANTIRAID_MODULES[id] as { label: string; help: string; limit?: number; windowSec?: number };
    return { id, label: m.label, help: m.help, hasLimit: m.limit !== undefined, hasWindow: m.windowSec !== undefined };
  });
  const enabled = ANTIRAID_MODULE_IDS.filter((id) => s.modules[id].enabled).length;

  return (
    <>
      <PageHeader title="Anti-raid" description="Protection contre les raids et les nukes. Les owners, le propriétaire du serveur et (selon le module) la whitelist sont exemptés." />
      <Grid>
        <Stat label="Niveau (secur)" value={LEVELS[s.level]} tone={s.level === "off" ? "danger" : "success"} />
        <Stat label="Modules actifs" value={`${enabled} / ${ANTIRAID_MODULE_IDS.length}`} />
        <Stat label="Mode raid" value={s.raidmode ? "ACTIF" : "Inactif"} tone={s.raidmode ? "danger" : "neutral"} hint={`Action : ${s.raidmodeAction}`} />
        <Stat label="Sanction par défaut" value={s.defaultPunishment} hint={s.restoreDeleted ? "Restauration auto activée" : "Restauration auto désactivée"} />
      </Grid>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Niveau de sécurité" description="Applique un préréglage à tous les modules.">
          <div className="flex flex-wrap gap-2">
            {(["off", "on", "max"] as const).map((lvl) => (
              <ActionButton key={lvl} guildId={guildId} action="antiraid.secur" input={{ level: lvl }} label={`Secur ${lvl}`} tone={s.level === lvl ? "primary" : "default"} confirm={`Passer l'anti-raid en « ${lvl} » ? Les réglages des modules seront remplacés.`} />
            ))}
          </div>
        </Card>
        <Card title="Mode raid" description="Chaque nouvel arrivant reçoit l'action configurée.">
          {s.raidmode ? (
            <ActionButton guildId={guildId} action="antiraid.raidmode" input={{ enabled: false }} label="Désactiver le mode raid" tone="primary" />
          ) : (
            <ActionButton guildId={guildId} action="antiraid.raidmode" input={{ enabled: true }} label="Activer le mode raid" tone="danger" confirm="Activer le mode raid ? Les nouveaux arrivants seront refoulés." />
          )}
        </Card>
        <Card title="Verrouillage total" description="Retire l'envoi de messages à @everyone sur tous les salons.">
          <div className="flex flex-wrap gap-2">
            <ActionButton guildId={guildId} action="antiraid.lockAll" input={{ locked: true }} label="Tout verrouiller" tone="danger" confirmWord="LOCK" />
            <ActionButton guildId={guildId} action="antiraid.lockAll" input={{ locked: false }} label="Tout déverrouiller" />
            <ActionButton guildId={guildId} action="antiraid.snapshot" label="Snapshot salons/rôles" tone="ghost" success="Snapshot enregistré." />
          </div>
        </Card>
      </div>

      <Card title="Modules" className="mt-4" description="Les réglages avancés (âge minimum des comptes, anti-lien, mode raid…) sont dans Réglages → Anti-raid.">
        <AntiraidModules guildId={guildId} modules={modules} value={s as unknown as Parameters<typeof AntiraidModules>[0]["value"]} />
      </Card>

      <Card title="Historique des événements" className="mt-4">
        {events.length === 0 ? (
          <Empty>Aucun événement anti-raid. 🎉</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead><tr><th>Date</th><th>Module</th><th>Auteur</th><th>Cible</th><th>Action</th><th>Détails</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(e.createdAt)}</td>
                    <td><Badge tone="danger">{e.module}</Badge></td>
                    <td><Mention id={e.executorId} /></td>
                    <td><Mention id={e.targetId} /></td>
                    <td className="text-sm">{e.action}{e.restored ? <> <Badge tone="success">restauré</Badge></> : null}</td>
                    <td>{e.details ? <details><summary className="cursor-pointer text-xs text-muted">voir</summary><JsonBlock value={e.details} /></details> : "—"}</td>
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

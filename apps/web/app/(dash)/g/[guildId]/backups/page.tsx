import { paths } from "@kami/core";
import { serverBackups } from "@kami/core/db";
import { desc, eq } from "drizzle-orm";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { ActionButton } from "@/components/client/action-button";
import { ActionForm } from "@/components/client/action-form";
import { Badge, Card, Empty, Mention, PageHeader, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { fmtBytes, fmtDate } from "@/lib/format";

async function dbBackups() {
  const names = await readdir(paths.dbBackups).catch(() => [] as string[]);
  const out: { name: string; size: number; mtime: number }[] = [];
  for (const name of names.filter((n) => n.endsWith(".db"))) {
    const s = await stat(join(paths.dbBackups, name)).catch(() => null);
    if (s) out.push({ name, size: s.size, mtime: s.mtimeMs });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

export default async function BackupsPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const rows = db().select().from(serverBackups).where(eq(serverBackups.guildId, guildId)).orderBy(desc(serverBackups.createdAt)).all();
  const files = await dbBackups();

  return (
    <>
      <PageHeader title="Backups" description="Sauvegardes de la structure du serveur (salons, rôles, permissions, emojis) et de la base de données de Kami." />
      <Card title="Créer une sauvegarde du serveur" className="mb-4">
        <ActionForm guildId={guildId} action="backup.create" submitLabel="Créer" success="Sauvegarde créée."
          fields={[
            { name: "name", label: "Nom", kind: "text", required: true, placeholder: "avant-refonte-salons" },
            { name: "kind", label: "Type", kind: "select", required: true, defaultValue: "server", options: [{ value: "server", label: "Serveur complet (salons, rôles, permissions)" }, { value: "emoji", label: "Emojis uniquement" }] },
          ]} />
      </Card>
      <Card title="Sauvegardes du serveur" className="mb-4" description="Le chargement recrée la structure sauvegardée. « Remplacer » supprime d'abord les salons et rôles actuels : à n'utiliser qu'après un nuke.">
        {rows.length === 0 ? <Empty>Aucune sauvegarde.</Empty> : (
          <TableWrap>
            <table className="table">
              <thead><tr><th>Nom</th><th>Type</th><th>Taille</th><th>Créée</th><th /></tr></thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td><strong>{b.name}</strong><div className="mono text-xs text-muted">{b.id}</div></td>
                    <td><Badge tone={b.kind === "server" ? "accent" : "info"}>{b.kind === "server" ? "serveur" : "emojis"}</Badge></td>
                    <td className="text-xs">{fmtBytes(b.sizeBytes)}</td>
                    <td className="text-xs text-muted">{fmtDate(b.createdAt)}<div>par <Mention id={b.createdBy} /></div></td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-1">
                        <ActionButton guildId={guildId} action="backup.load" input={{ backupId: b.id, deleteExisting: false }} label="Charger" size="sm" confirmWord="CHARGER" success="Chargement terminé." />
                        <ActionButton guildId={guildId} action="backup.load" input={{ backupId: b.id, deleteExisting: true }} label="Remplacer tout" size="sm" tone="danger" confirm="ATTENTION : tous les salons et rôles actuels seront supprimés avant la restauration." confirmWord="REMPLACER" success="Restauration terminée." />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <Card title="Sauvegardes de la base de données" description={`Automatiques toutes les 6 h (14 conservées) dans ${paths.dbBackups}.`}>
        {files.length === 0 ? <Empty>Aucune sauvegarde pour l'instant (créée au démarrage du bot).</Empty> : (
          <ul className="divide-y divide-line/60 text-sm">
            {files.map((f) => (
              <li key={f.name} className="flex justify-between gap-2 py-1.5"><span className="mono text-xs">{f.name}</span><span className="text-xs text-muted">{fmtBytes(f.size)} · {fmtDate(f.mtime)}</span></li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

import { giveawayEntries, giveaways, inviteBonus, levels, memberInvites, rolemenus } from "@kami/core/db";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { ActionButton } from "@/components/client/action-button";
import { ActionForm } from "@/components/client/action-form";
import { EmbedBuilder } from "@/components/client/embed-builder";
import { RolemenuEditor } from "@/components/client/rolemenu-editor";
import { Badge, Card, Empty, Mention, PageHeader, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { fmtDate, fmtDuration } from "@/lib/format";
import { channelName, loadMeta } from "@/lib/meta";

export default async function CommunityPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const d = db();
  const { meta, lite } = await loadMeta(guildId);

  const topLevels = d.select().from(levels).where(eq(levels.guildId, guildId)).orderBy(desc(levels.xp)).limit(20).all();
  const inv = d
    .select({
      inviterId: memberInvites.inviterId,
      valid: sql<number>`sum(case when ${memberInvites.type} = 'normal' and ${memberInvites.leftAt} is null then 1 else 0 end)`,
      left: sql<number>`sum(case when ${memberInvites.leftAt} is not null then 1 else 0 end)`,
      fake: sql<number>`sum(case when ${memberInvites.type} = 'fake' then 1 else 0 end)`,
    })
    .from(memberInvites)
    .where(and(eq(memberInvites.guildId, guildId), isNotNull(memberInvites.inviterId)))
    .groupBy(memberInvites.inviterId)
    .all();
  const bonus = new Map(d.select().from(inviteBonus).where(eq(inviteBonus.guildId, guildId)).all().map((b) => [b.userId, b.bonus]));
  const topInvites = inv
    .map((r) => ({ ...r, bonus: bonus.get(r.inviterId!) ?? 0, total: r.valid + (bonus.get(r.inviterId!) ?? 0) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 20);

  const gws = d.select().from(giveaways).where(eq(giveaways.guildId, guildId)).orderBy(desc(giveaways.createdAt)).limit(20).all();
  const gwCounts = new Map(
    gws.length ? d.select({ id: giveawayEntries.giveawayId, c: sql<number>`count(*)` }).from(giveawayEntries).where(inArray(giveawayEntries.giveawayId, gws.map((g) => g.id))).groupBy(giveawayEntries.giveawayId).all().map((r) => [r.id, r.c]) : [],
  );
  const menus = d.select().from(rolemenus).where(eq(rolemenus.guildId, guildId)).orderBy(desc(rolemenus.createdAt)).all();

  return (
    <>
      <PageHeader
        title="Communauté"
        description="Classements, giveaways, rolemenus et messages du bot."
        actions={<ActionButton guildId={guildId} action="counters.refresh" label="Rafraîchir les compteurs" success="Compteurs mis à jour." />}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="🏆 Niveaux">
          {topLevels.length === 0 ? <Empty>Aucune donnée (module Niveaux désactivé ?).</Empty> : (
            <TableWrap>
              <table className="table">
                <thead><tr><th>#</th><th>Membre</th><th>Niveau</th><th>XP</th><th>Messages</th><th>Vocal</th></tr></thead>
                <tbody>
                  {topLevels.map((l, i) => (
                    <tr key={l.userId}><td>{i + 1}</td><td><Mention id={l.userId} /></td><td>{l.level}</td><td>{l.xp}</td><td>{l.messages}</td><td className="text-xs">{fmtDuration(l.voiceSeconds * 1000)}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
        <Card title="📨 Invitations">
          {topInvites.length === 0 ? <Empty>Aucune invitation suivie.</Empty> : (
            <TableWrap>
              <table className="table">
                <thead><tr><th>#</th><th>Membre</th><th>Total</th><th>Valides</th><th>Partis</th><th>Faux</th><th>Bonus</th></tr></thead>
                <tbody>
                  {topInvites.map((r, i) => (
                    <tr key={r.inviterId}><td>{i + 1}</td><td><Mention id={r.inviterId} /></td><td className="font-semibold">{r.total}</td><td>{r.valid}</td><td>{r.left}</td><td>{r.fake}</td><td>{r.bonus}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>

        <Card title="🎉 Giveaways">
          <ActionForm guildId={guildId} meta={lite} action="giveaway.create" submitLabel="Lancer le giveaway" success="Giveaway lancé."
            fields={[
              { name: "channelId", label: "Salon", kind: "channel", required: true, channelKinds: ["text", "announcement"] },
              { name: "prize", label: "Lot", kind: "text", required: true },
              { name: "winners", label: "Gagnants", kind: "number", required: true, defaultValue: 1, min: 1, max: 50 },
              { name: "durationMs", label: "Durée", kind: "duration", required: true, placeholder: "1d" },
              { name: "requirements.roleId", label: "Rôle requis", kind: "role" },
              { name: "requirements.minLevel", label: "Niveau minimum", kind: "number" },
              { name: "requirements.minInvites", label: "Invitations minimum", kind: "number" },
              { name: "requirements.minAccountAgeDays", label: "Âge du compte minimum (jours)", kind: "number" },
            ]} />
          {gws.length ? (
            <ul className="mt-4 divide-y divide-line/60 border-t border-line">
              {gws.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <strong>{g.prize}</strong> <span className="text-muted">— {channelName(meta, g.channelId)} · {gwCounts.get(g.id) ?? 0} participant(s) · {g.ended ? `terminé (${g.winnerIds.length} gagnant(s))` : `fin ${fmtDate(g.endsAt)}`}</span>
                  </span>
                  <span className="flex gap-1">
                    {!g.ended ? <ActionButton guildId={guildId} action="giveaway.end" input={{ giveawayId: g.id }} label="Terminer" size="sm" confirm="Terminer maintenant et tirer les gagnants ?" /> : <ActionButton guildId={guildId} action="giveaway.reroll" input={{ giveawayId: g.id }} label="Reroll" size="sm" confirm="Tirer de nouveaux gagnants ?" />}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>

      </div>

      <Card title="🎭 Rolemenus" className="mt-4" description="Menus de rôles en boutons, liste déroulante ou réactions.">
        <RolemenuEditor guildId={guildId} meta={lite} menus={menus.map((m) => ({ id: m.id, channelId: m.channelId, mode: m.mode, title: m.title, description: m.description ?? "", options: m.options, maxValues: m.maxValues, exclusive: m.exclusive, messageId: m.messageId }))} />
      </Card>

      <Card title="✉️ Embed builder" className="mt-4" description="Compose un message ou un embed et envoie-le au nom de Kami.">
        <EmbedBuilder guildId={guildId} meta={lite} />
      </Card>
    </>
  );
}

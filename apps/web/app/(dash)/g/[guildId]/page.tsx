import { logs, messageCache, raidEvents, sanctions } from "@kami/core/db";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { ActivityChart } from "@/components/client/charts";
import { CategoryBadge, prettySummary } from "@/components/log-row";
import { Card, Empty, Grid, PageHeader, Stat } from "@/components/ui";
import { getBotStatus } from "@/lib/bot";
import { db } from "@/lib/db";
import { fmtDay, fmtDuration, fmtRelative } from "@/lib/format";

const DAY = 86_400_000;

export default async function Overview({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const d = db();
  const now = Date.now();
  const since14 = Math.floor((now - 13 * DAY) / DAY) * DAY;
  const status = await getBotStatus();
  const guild = status?.guilds.find((g) => g.id === guildId);

  const count = (q: { c: number } | undefined) => q?.c ?? 0;
  const messages24 = count(d.select({ c: sql<number>`count(*)` }).from(messageCache).where(and(eq(messageCache.guildId, guildId), gt(messageCache.createdAt, now - DAY))).get());
  const sanctions7 = count(d.select({ c: sql<number>`count(*)` }).from(sanctions).where(and(eq(sanctions.guildId, guildId), gt(sanctions.createdAt, now - 7 * DAY))).get());
  const raids7 = count(d.select({ c: sql<number>`count(*)` }).from(raidEvents).where(and(eq(raidEvents.guildId, guildId), gt(raidEvents.createdAt, now - 7 * DAY))).get());

  const dayExpr = (col: unknown) => sql<number>`cast(${col} / ${DAY} as integer)`;
  const group = (rows: { day: number; c: number }[]) => new Map(rows.map((r) => [r.day, r.c]));
  const msgRows = group(
    d.select({ day: dayExpr(messageCache.createdAt), c: sql<number>`count(*)` }).from(messageCache).where(and(eq(messageCache.guildId, guildId), gt(messageCache.createdAt, since14))).groupBy(dayExpr(messageCache.createdAt)).all(),
  );
  const memberRows = group(
    d.select({ day: dayExpr(logs.createdAt), c: sql<number>`count(*)` }).from(logs).where(and(eq(logs.guildId, guildId), eq(logs.category, "members"), gt(logs.createdAt, since14))).groupBy(dayExpr(logs.createdAt)).all(),
  );
  const sanctionRows = group(
    d.select({ day: dayExpr(sanctions.createdAt), c: sql<number>`count(*)` }).from(sanctions).where(and(eq(sanctions.guildId, guildId), gt(sanctions.createdAt, since14))).groupBy(dayExpr(sanctions.createdAt)).all(),
  );
  const chart = Array.from({ length: 14 }, (_, i) => {
    const day = Math.floor(since14 / DAY) + i;
    return { day: fmtDay(day * DAY), messages: msgRows.get(day) ?? 0, membres: memberRows.get(day) ?? 0, sanctions: sanctionRows.get(day) ?? 0 };
  });
  const recent = d.select().from(logs).where(eq(logs.guildId, guildId)).orderBy(desc(logs.createdAt)).limit(10).all();

  return (
    <>
      <PageHeader title={guild?.name ?? "Vue d'ensemble"} description="État du bot et activité du serveur." />
      <Grid>
        <Stat label="Bot" value={status?.online ? "En ligne" : "Hors ligne"} tone={status?.online ? "success" : "danger"} hint={status ? `Ping ${status.pingMs} ms · v${status.version}` : "API interne injoignable"} />
        <Stat label="Disponibilité" value={status ? fmtDuration(status.uptimeMs) : "—"} hint={status ? `${status.memoryMb} Mo de RAM` : undefined} />
        <Stat label="Membres" value={guild?.memberCount ?? "—"} hint={`${messages24} messages sur 24 h`} />
        <Stat label="Sécurité (7 j)" value={`${sanctions7} / ${raids7}`} tone={raids7 > 0 ? "warn" : "neutral"} hint="sanctions / événements anti-raid" />
      </Grid>
      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card title="Activité sur 14 jours" className="lg:col-span-3">
          <ActivityChart data={chart} />
        </Card>
        <Card title="Derniers logs" className="lg:col-span-2" actions={<a href={`/g/${guildId}/logs`} className="btn btn-sm">Tout voir</a>}>
          {recent.length === 0 ? (
            <Empty>Aucun log pour l'instant.</Empty>
          ) : (
            <ul className="space-y-2.5">
              {recent.map((l) => (
                <li key={l.id} className="text-sm">
                  <div className="flex items-center gap-2">
                    <CategoryBadge category={l.category} />
                    <span className="text-xs text-muted">{fmtRelative(l.createdAt, now)}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-text/90">{prettySummary(l.summary)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

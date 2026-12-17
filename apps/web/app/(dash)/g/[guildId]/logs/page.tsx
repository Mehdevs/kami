import { LOG_CATEGORIES, LOG_CATEGORY_LABELS, type LogCategory } from "@kami/core";
import { logs } from "@kami/core/db";
import { and, desc, eq, gte, like, lte, or, type SQL } from "drizzle-orm";
import { LiveLogs } from "@/components/client/live-logs";
import { CategoryBadge, prettySummary } from "@/components/log-row";
import { Card, Empty, JsonBlock, Mention, PageHeader, Pagination, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/format";

const PAGE_SIZE = 50;
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function LogsPage({ params, searchParams }: { params: Promise<{ guildId: string }>; searchParams: Promise<SP> }) {
  const { guildId } = await params;
  const sp = await searchParams;
  const category = one(sp.category);
  const user = one(sp.user);
  const channel = one(sp.channel);
  const q = one(sp.q);
  const from = one(sp.from);
  const to = one(sp.to);
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const where: SQL[] = [eq(logs.guildId, guildId)];
  if ((LOG_CATEGORIES as readonly string[]).includes(category)) where.push(eq(logs.category, category as LogCategory));
  if (/^\d+$/.test(user)) where.push(or(eq(logs.actorId, user), eq(logs.targetId, user))!);
  if (/^\d+$/.test(channel)) where.push(eq(logs.channelId, channel));
  if (q) where.push(or(like(logs.summary, `%${q}%`), like(logs.event, `%${q}%`))!);
  if (from && Number.isFinite(Date.parse(from))) where.push(gte(logs.createdAt, Date.parse(from)));
  if (to && Number.isFinite(Date.parse(to))) where.push(lte(logs.createdAt, Date.parse(to) + 86_399_999));

  const rows = db().select().from(logs).where(and(...where)).orderBy(desc(logs.createdAt)).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE).all();
  const hasNext = rows.length > PAGE_SIZE;
  const qs = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ category, user, channel, q, from, to })) if (v) u.set(k, v);
    u.set("page", String(p));
    return `?${u}`;
  };

  return (
    <>
      <PageHeader title="Logs" description="Tout ce que Kami enregistre : messages, membres, modération, vocal, serveur, anti-raid et dashboard." />
      <Card title="En direct" className="mb-4">
        <LiveLogs guildId={guildId} />
      </Card>
      <Card title="Recherche">
        <form className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6" method="get">
          <div className="col-span-2 md:col-span-2">
            <label htmlFor="q" className="label">Texte</label>
            <input id="q" name="q" defaultValue={q} className="input" placeholder="mot-clé, événement…" />
          </div>
          <div>
            <label htmlFor="category" className="label">Catégorie</label>
            <select id="category" name="category" defaultValue={category} className="input">
              <option value="">Toutes</option>
              {LOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>{LOG_CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="user" className="label">Membre (ID)</label>
            <input id="user" name="user" defaultValue={user} className="input mono" inputMode="numeric" />
          </div>
          <div>
            <label htmlFor="from" className="label">Du</label>
            <input id="from" name="from" type="date" defaultValue={from} className="input" />
          </div>
          <div>
            <label htmlFor="to" className="label">Au</label>
            <input id="to" name="to" type="date" defaultValue={to} className="input" />
          </div>
          <div className="col-span-2 md:col-span-2">
            <label htmlFor="channel" className="label">Salon (ID)</label>
            <input id="channel" name="channel" defaultValue={channel} className="input mono" inputMode="numeric" />
          </div>
          <div className="col-span-2 flex items-end gap-2 md:col-span-4">
            <button type="submit" className="btn btn-primary">Rechercher</button>
            <a href="?" className="btn btn-ghost">Réinitialiser</a>
          </div>
        </form>
        {rows.length === 0 ? (
          <Empty>Aucun log ne correspond.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Catégorie</th>
                  <th>Résumé</th>
                  <th className="hidden md:table-cell">Auteur / cible</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, PAGE_SIZE).map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(l.createdAt)}</td>
                    <td><CategoryBadge category={l.category} /></td>
                    <td className="max-w-xl">
                      <details>
                        <summary className="cursor-pointer break-words">{prettySummary(l.summary)}</summary>
                        <div className="mt-2 space-y-1 text-xs text-muted">
                          <p>Événement : <span className="mono">{l.event}</span>{l.channelId ? <> · salon <Mention id={l.channelId} prefix="#" /></> : null}</p>
                          {l.data ? <JsonBlock value={l.data} /> : null}
                        </div>
                      </details>
                    </td>
                    <td className="hidden text-xs md:table-cell">
                      <Mention id={l.actorId} />
                      {l.targetId ? <> → <Mention id={l.targetId} /></> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <Pagination page={page} hasNext={hasNext} makeHref={qs} />
      </Card>
    </>
  );
}

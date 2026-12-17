import { redirect } from "next/navigation";
import { Empty, KamiSeal } from "@/components/ui";
import { listGuilds } from "@/lib/guilds";

export default async function Home() {
  const { guilds, online } = await listGuilds();
  if (guilds.length === 1) redirect(`/g/${guilds[0]!.id}`);
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div className="flex items-center gap-4">
        <KamiSeal size={56} />
        <div>
          <p className="eyebrow">Kami · 神</p>
          <h1 className="text-3xl font-extrabold">Choisis un serveur</h1>
        </div>
      </div>
      <div className="brush-rule mt-4" aria-hidden />
      <p className="mt-3 text-sm text-muted">{online ? "Serveurs où veille Kami." : "Le bot est hors ligne : seuls les serveurs déjà configurés sont listés."}</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {guilds.length === 0 ? (
          <div className="sm:col-span-2">
            <Empty>Aucun serveur. Démarre le bot et invite-le sur ton serveur (commande +botconfig invite).</Empty>
          </div>
        ) : (
          guilds.map((g) => (
            <a key={g.id} href={`/g/${g.id}`} className="card group flex items-center gap-3 p-4 transition hover:-translate-y-0.5 hover:border-accent/60">
              {g.icon ? (
                <img src={g.icon} alt="" className="size-12 rounded-lg ring-2 ring-line transition group-hover:ring-accent/60" />
              ) : (
                <div className="grid size-12 place-items-center rounded-lg bg-panel-2 font-display text-lg font-bold">{g.name.slice(0, 2)}</div>
              )}
              <div className="min-w-0">
                <p className="truncate font-display text-lg font-bold">{g.name}</p>
                <p className="text-xs text-muted">{g.memberCount !== null ? `${g.memberCount} membres` : "Bot absent ou hors ligne"}</p>
              </div>
            </a>
          ))
        )}
      </div>
    </main>
  );
}

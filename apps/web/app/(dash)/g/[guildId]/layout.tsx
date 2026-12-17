import { notFound } from "next/navigation";
import { Sidebar } from "@/components/client/sidebar";
import { listGuilds } from "@/lib/guilds";
import { validGuildId } from "@/lib/http";
import { requireSession } from "@/lib/session";

export default async function GuildLayout({ children, params }: { children: React.ReactNode; params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  if (!validGuildId(guildId)) notFound();
  const session = await requireSession();
  const { guilds, online } = await listGuilds();
  const current = guilds.find((g) => g.id === guildId);
  return (
    <div className="min-h-dvh lg:pl-64">
      <Sidebar guildId={guildId} guildName={current?.name ?? guildId} guilds={guilds.map((g) => ({ id: g.id, name: g.name }))} user={{ username: session.username, avatar: session.avatar }} />
      {!online ? (
        <div role="status" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          ⚠️ Le bot est hors ligne : les données affichées viennent de la base, les actions sont indisponibles.
        </div>
      ) : current && !current.live ? (
        <div role="status" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          ⚠️ Kami n'est plus sur ce serveur : les actions sont indisponibles.
        </div>
      ) : null}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}

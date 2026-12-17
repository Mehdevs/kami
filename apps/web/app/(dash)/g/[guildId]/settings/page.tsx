import { defaultSettings, descriptors, isSectionId } from "@kami/core/settings";
import Link from "next/link";
import { SettingsForm } from "@/components/client/settings-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/format";
import { loadMeta } from "@/lib/meta";
import { readSettings } from "@/lib/settings";

const GROUP_ORDER = ["général", "sécurité", "modération", "communauté"] as const;

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ guildId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { guildId } = await params;
  const sp = await searchParams;
  const requested = typeof sp.section === "string" ? sp.section : "general";
  const current = descriptors.find((d) => d.id === requested) ?? descriptors[0]!;
  const settings = readSettings(guildId);
  const { lite } = await loadMeta(guildId);
  const id = current.id;
  const value = isSectionId(id) ? (settings[id] as Record<string, unknown>) : {};
  const defaults = isSectionId(id) ? (defaultSettings()[id] as Record<string, unknown>) : {};

  return (
    <>
      <PageHeader title="Réglages" description="Chaque section est validée côté serveur puis appliquée en direct au bot." />
      <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Sections" className="card h-fit p-2 lg:sticky lg:top-6">
          {GROUP_ORDER.map((g) => {
            const items = descriptors.filter((d) => d.group === g);
            if (!items.length) return null;
            return (
              <div key={g} className="mb-2">
                <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">{g}</p>
                <ul className="flex flex-wrap gap-1 lg:block lg:space-y-0.5">
                  {items.map((d) => (
                    <li key={d.id}>
                      <Link
                        href={`?section=${d.id}`}
                        aria-current={d.id === id ? "page" : undefined}
                        className={cn("block rounded-md px-2 py-1 text-sm", d.id === id ? "bg-accent/15 text-accent-2" : "text-muted hover:bg-panel-2 hover:text-text")}
                      >
                        {d.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <Card title={current.title} description={current.description}>
          {!lite ? <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Bot hors ligne : les salons et rôles s'affichent sous forme d'ID.</p> : null}
          <SettingsForm key={id} guildId={guildId} descriptor={current} value={value} defaults={defaults} meta={lite} />
        </Card>
      </div>
    </>
  );
}

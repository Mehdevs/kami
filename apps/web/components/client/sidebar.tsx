"use client";

import {
  Archive,
  Bot,
  Gauge,
  Gavel,
  LayoutDashboard,
  Menu,
  ScrollText,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { KamiSeal } from "@/components/ui";
import { cn } from "@/lib/format";

const NAV = [
  { group: "Général", items: [
    { href: "", label: "Vue d'ensemble", icon: LayoutDashboard },
    { href: "/logs", label: "Logs", icon: ScrollText },
  ] },
  { group: "Sécurité", items: [
    { href: "/moderation", label: "Modération", icon: Gavel },
    { href: "/antiraid", label: "Anti-raid", icon: ShieldAlert },
  ] },
  { group: "Serveur", items: [
    { href: "/community", label: "Communauté", icon: Sparkles },
    { href: "/settings", label: "Réglages", icon: Settings },
    { href: "/backups", label: "Backups", icon: Archive },
    { href: "/bot", label: "Bot & accès", icon: Bot },
  ] },
] as const;

export function Sidebar({ guildId, guildName, guilds, user }: { guildId: string; guildName: string; guilds: { id: string; name: string }[]; user: { username: string; avatar: string | null } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const base = `/g/${guildId}`;

  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4" aria-label="Navigation principale">
      {NAV.map((section) => (
        <div key={section.group}>
          <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[0.2em] text-muted/70">{section.group}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const href = `${base}${item.href}`;
              const active = item.href === "" ? pathname === base : pathname.startsWith(href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition",
                      active ? "bg-accent/12 text-paper before:absolute before:inset-y-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-accent" : "text-muted hover:bg-panel-2 hover:text-text",
                    )}
                  >
                    <Icon className={cn("size-4", active ? "text-accent-2" : "")} aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const header = (
    <div className="flex items-center gap-3 border-b border-line/60 px-4 py-4">
      <KamiSeal size={40} />
      <div className="min-w-0">
        <p className="font-display text-lg font-extrabold leading-tight">
          Kami <span className="ml-0.5 text-sm text-accent-2">神</span>
        </p>
        {guilds.length > 1 ? (
          <select
            aria-label="Changer de serveur"
            className="mt-0.5 max-w-40 truncate bg-transparent text-xs text-muted focus:outline-none"
            value={guildId}
            onChange={(e) => (window.location.href = `/g/${e.target.value}`)}
          >
            {guilds.map((g) => (
              <option key={g.id} value={g.id} className="bg-panel">
                {g.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="truncate text-xs text-muted">{guildName}</p>
        )}
      </div>
    </div>
  );

  const footer = (
    <div className="flex items-center gap-2 border-t border-line px-4 py-3">
      {user.avatar ? <img src={user.avatar} alt="" className="size-7 rounded-full" /> : <Gauge className="size-6 text-muted" aria-hidden />}
      <span className="min-w-0 flex-1 truncate text-sm">{user.username}</span>
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="btn btn-ghost btn-sm" title="Se déconnecter">
          Quitter
        </button>
      </form>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/95 px-4 py-2 backdrop-blur lg:hidden">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <KamiSeal size={28} />
          {guildName}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Ouvrir le menu" onClick={() => setOpen(true)}>
          <Menu className="size-5" />
        </button>
      </div>
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-line bg-panel lg:flex">
        {header}
        {nav}
        {footer}
      </aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-ink/75 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-line bg-panel">
            <div className="flex items-center justify-between pr-2">
              {header}
              <button type="button" className="btn btn-ghost btn-sm" aria-label="Fermer" onClick={() => setOpen(false)}>
                <X className="size-5" />
              </button>
            </div>
            {nav}
            {footer}
          </aside>
        </div>
      ) : null}
    </>
  );
}

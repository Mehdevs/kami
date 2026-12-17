import { redirect } from "next/navigation";
import { KamiSeal } from "@/components/ui";
import { getSession } from "@/lib/session";

const ERRORS: Record<string, string> = {
  forbidden: "Ce compte Discord n'est pas autorisé. Seuls le créateur et les owners du bot (+owner add) ont accès au dashboard.",
  state: "La connexion a expiré ou a été altérée. Réessaie.",
  oauth: "Discord a refusé la connexion. Vérifie DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET et l'URL de redirection.",
  config: "OAuth Discord non configuré : renseigne DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET dans .env.",
};

function DiscordLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-current">
      <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.64 12.64 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.23 2a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42Z" />
    </svg>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await getSession().catch(() => null)) redirect("/");
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_35%,rgb(210_69_45/0.35),transparent_55%)]" />
      <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/85 to-ink/30" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink/90 via-transparent to-ink/40" />

      <div className="relative w-full max-w-md">
        <div className="card border-line/80 bg-panel/85 p-7 text-center backdrop-blur-md sm:p-9">
          <KamiSeal size={92} className="mx-auto" />
          <p className="eyebrow mt-5">Kami · Dashboard</p>
          <h1 className="mt-1 text-4xl font-extrabold">
            Kami <span className="text-accent-2">神</span>
          </h1>
          <div className="brush-rule mx-auto mt-3" aria-hidden />
          <p className="mt-3 text-sm text-muted">Le gardien du dojo : sécurité, modération, logs et communauté réunis au même endroit.</p>

          {error ? (
            <p role="alert" className="mt-5 rounded-lg border border-red-500/50 bg-blood/30 px-3 py-2 text-left text-sm text-red-200">
              {error}
            </p>
          ) : null}

          <a href="/api/auth/login" className="btn btn-primary mt-7 w-full py-3 text-base">
            <DiscordLogo />
            Se connecter avec Discord
          </a>
          <p className="mt-4 text-xs text-muted">Accès réservé au créateur et aux owners du bot.</p>
        </div>
        <p className="mt-4 text-center font-display text-xs tracking-[0.3em] text-muted/70">守 · 護 · 神</p>
      </div>
    </main>
  );
}

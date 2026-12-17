"use client";

export default function GuildError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="card mx-auto max-w-lg border-t-[3px] border-t-accent p-7 text-center">
      <p className="eyebrow">Erreur · 誤</p>
      <h1 className="mt-1 text-2xl font-extrabold">Impossible d'afficher cette page</h1>
      <p className="mt-2 text-sm text-muted">{error.message || "Erreur inattendue."}</p>
      {error.digest ? <p className="mono mt-1 text-xs text-muted">Réf. {error.digest}</p> : null}
      <button type="button" className="btn btn-primary mt-5" onClick={reset}>Réessayer</button>
    </div>
  );
}

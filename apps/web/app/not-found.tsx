import { KamiSeal } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="card max-w-sm p-7 text-center">
        <KamiSeal size={56} className="mx-auto" />
        <p className="eyebrow mt-4">404 · 迷子</p>
        <h1 className="mt-1 text-2xl font-extrabold">Page introuvable</h1>
        <p className="mt-2 text-sm text-muted">Ce chemin ne mène nulle part dans le dojo.</p>
        <a href="/" className="btn btn-primary mt-5">Retour au dashboard</a>
      </div>
    </main>
  );
}

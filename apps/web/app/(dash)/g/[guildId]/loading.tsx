export default function Loading() {
  return (
    <div role="status" aria-label="Chargement" className="animate-pulse space-y-4">
      <div className="h-40 rounded-xl border border-line bg-panel sm:h-48" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 rounded-xl border border-line bg-panel" />)}
      </div>
      <div className="h-72 rounded-xl border border-line bg-panel" />
    </div>
  );
}

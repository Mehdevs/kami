const UNITS: Record<string, number> = {
  s: 1_000,
  sec: 1_000,
  m: 60_000,
  min: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  j: 86_400_000,
  w: 604_800_000,
  sem: 604_800_000,
  mo: 2_592_000_000,
  y: 31_536_000_000,
  a: 31_536_000_000,
};

const TOKEN = /(\d+)\s*(mo|sem|sec|min|[smhdjwya])/gi;

export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  let total = 0;
  let consumed = 0;
  for (const match of text.matchAll(TOKEN)) {
    const unit = UNITS[match[2]!.toLowerCase()];
    if (!unit) return null;
    total += Number(match[1]) * unit;
    consumed += match[0].length;
  }
  if (total <= 0 || consumed !== text.replace(/\s+/g, "").length) return null;
  return total;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return "moins d'une seconde";
  const parts: string[] = [];
  const steps: [number, string][] = [
    [86_400_000, "j"],
    [3_600_000, "h"],
    [60_000, "min"],
    [1_000, "s"],
  ];
  let rest = ms;
  for (const [size, label] of steps) {
    const n = Math.floor(rest / size);
    if (n > 0) {
      parts.push(`${n} ${label}`);
      rest -= n * size;
    }
    if (parts.length === 3) break;
  }
  return parts.join(" ");
}

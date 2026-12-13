/** Minimal accessible horizontal bar chart (SVG). Values come from real data only; empty input renders nothing. */
export function BarChart({ rows, format = (n) => n.toLocaleString(), label }: { rows: { label: string; value: number; note?: string }[]; format?: (n: number) => string; label: string }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul aria-label={label} className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-muted" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden>
            <span className="block h-full rounded-full bg-gradient-to-r from-accent to-accent-2" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </span>
          <span className="tabular-nums">
            {format(r.value)}
            {r.note && <span className="ml-1 text-xs text-muted">{r.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

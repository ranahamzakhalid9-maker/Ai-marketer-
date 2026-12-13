/**
 * Pure scheduling helpers (no I/O) so they can be unit tested.
 * "Slots" are concrete UTC instants derived from the owner's preferred weekdays/times in their timezone.
 */

/** Offset (ms) of `tz` from UTC at the given instant. */
export function tzOffsetMs(tz: string, at: Date): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Local wall-clock time in `tz` -> UTC epoch ms (handles DST by re-checking the offset). */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off1 = tzOffsetMs(tz, new Date(guess));
  const t = guess - off1;
  const off2 = tzOffsetMs(tz, new Date(t));
  return guess - off2;
}

export function localParts(tz: string, at: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday!);
  return { y: +p.year!, m: +p.month!, d: +p.day!, dow, key: `${p.year}-${p.month}-${p.day}` };
}

export interface SlotConfig {
  preferredDays: number[]; // 0 = Sunday
  preferredTimes: string[]; // "HH:MM"
  timezone: string;
  maxReelsPerDay: number;
}

/**
 * Next `count` free slots strictly after `from`, honouring days, times and the per-day cap.
 * `taken` are already-scheduled/published instants (epoch ms) that consume the daily cap and cannot be reused.
 */
export function nextSlots(cfg: SlotConfig, count: number, from: Date, taken: number[] = []): number[] {
  const out: number[] = [];
  const perDay = new Map<string, number>();
  for (const t of taken) {
    const k = localParts(cfg.timezone, new Date(t)).key;
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
  }
  const takenSet = new Set(taken);
  const times = [...cfg.preferredTimes].sort();
  for (let dayOffset = 0; dayOffset < 400 && out.length < count; dayOffset++) {
    const probe = new Date(from.getTime() + dayOffset * 86400000);
    const { y, m, d, dow, key } = localParts(cfg.timezone, probe);
    if (!cfg.preferredDays.includes(dow)) continue;
    for (const hhmm of times) {
      if (out.length >= count) break;
      if ((perDay.get(key) ?? 0) >= cfg.maxReelsPerDay) break;
      const [hh, mm] = hhmm.split(":").map(Number) as [number, number];
      const t = zonedToUtc(y, m, d, hh, mm, cfg.timezone);
      if (t <= from.getTime() || takenSet.has(t)) continue;
      out.push(t);
      takenSet.add(t);
      perDay.set(key, (perDay.get(key) ?? 0) + 1);
    }
  }
  return out;
}

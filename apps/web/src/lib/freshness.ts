import { fmtFechaCorte } from "./format";

export type FreshnessState = "live" | "fresh" | "aging" | "stale" | "closed";

export interface FreshnessResult {
  state: FreshnessState;
  label: string;
  ageBizDays: number;
}

/** Current YYYY-MM-DD in America/Lima (UTC-5, Peru has no DST). */
function todayLimaDate(now: Date): Date {
  const limaMs = now.getTime() - 5 * 3_600_000;
  const d = new Date(limaMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseIsoUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function prevBusinessDay(d: Date): Date {
  const cur = new Date(d.getTime() - 86_400_000);
  while (cur.getUTCDay() === 0 || cur.getUTCDay() === 6) {
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return cur;
}

function countBusinessDaysBetween(from: Date, to: Date): number {
  if (from >= to) return 0;
  let count = 0;
  const cur = new Date(from.getTime());
  while (cur < to && count < 60) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

export function computeFreshness(opts: {
  as_of: string;
  origin: "live" | "snapshot";
  now?: Date;
}): FreshnessResult {
  const now = opts.now ?? new Date();
  const limaToday = todayLimaDate(now);
  const cutoff = parseIsoUtc(opts.as_of);
  const fecha = fmtFechaCorte(opts.as_of);

  if (!cutoff) {
    return {
      state: "stale",
      label: `Corte SIAF ${fecha} · desactualizado, verifica en MEF`,
      ageBizDays: 99,
    };
  }

  if (cutoff.getUTCFullYear() < limaToday.getUTCFullYear()) {
    return {
      state: "closed",
      label: `Cierre ${cutoff.getUTCFullYear()} · corte final ${fecha}`,
      ageBizDays: 0,
    };
  }

  const expectedCutoff = prevBusinessDay(limaToday);
  const ageBizDays = countBusinessDaysBetween(cutoff, expectedCutoff);

  if (opts.origin === "live" && ageBizDays <= 0) {
    return {
      state: "live",
      label: `Corte diario SIAF · ${fecha}`,
      ageBizDays,
    };
  }

  if (ageBizDays <= 1) {
    return {
      state: "fresh",
      label: `Corte SIAF ${fecha} · se actualiza cada día`,
      ageBizDays,
    };
  }

  if (ageBizDays <= 4) {
    return {
      state: "aging",
      label: `Corte SIAF ${fecha} · hace ${ageBizDays} días hábiles`,
      ageBizDays,
    };
  }

  return {
    state: "stale",
    label: `Corte SIAF ${fecha} · desactualizado, verifica en MEF`,
    ageBizDays,
  };
}

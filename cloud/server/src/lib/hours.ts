import { z } from "zod";

// Horario de pedidos online y horas de recogida, en hora de España
// peninsular sea cual sea la zona horaria del servidor (Azure va en UTC).

export const TIME_ZONE = "Europe/Madrid";
/** Las horas de recogida se ofrecen de 15 en 15 minutos */
export const SLOT_MINUTES = 15;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida (HH:MM)");
const range = z
  .tuple([hhmm, hhmm])
  .refine(([open, close]) => open < close, "La hora de cierre debe ser posterior a la de apertura");

/** { "1": [["13:00","16:00"], ["20:00","23:30"]], ... } — 1 = lunes … 7 = domingo */
export const weeklyHoursSchema = z
  .record(z.enum(["1", "2", "3", "4", "5", "6", "7"]), z.array(range).max(4))
  .refine(
    (week) =>
      Object.values(week).every((ranges) =>
        [...ranges].sort(([a], [b]) => a.localeCompare(b)).every((r, i, all) => i === 0 || all[i - 1][1] <= r[0]),
      ),
    "Los tramos de un mismo día no pueden solaparse",
  );
export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const pad = (n: number) => String(n).padStart(2, "0");
export const minutesToHHMM = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Fecha y hora de pared en Madrid de un instante. */
export function madridParts(at: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday) + 1;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    seconds: Number(parts.second),
    weekday: String(weekday) as keyof WeeklyHours,
  };
}

/** Desfase de Madrid respecto a UTC (en minutos) en un instante: +60 en invierno, +120 en verano. */
function madridOffset(at: Date) {
  const p = madridParts(at);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, Math.floor(p.minutes / 60), p.minutes % 60, p.seconds);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** Instante de una hora de pared en Madrid (`minutes` desde medianoche) del mismo día que `ref`. */
export function madridTime(ref: Date, minutes: number): Date {
  const p = madridParts(ref);
  const guess = Date.UTC(p.year, p.month - 1, p.day, Math.floor(minutes / 60), minutes % 60);
  // Con el desfase de esa hora (dos pasadas por si se cruza el cambio de hora)
  let t = guess - madridOffset(new Date(guess)) * 60_000;
  t = guess - madridOffset(new Date(t)) * 60_000;
  return new Date(t);
}

export interface OrderingWindow {
  /** Se pueden hacer pedidos ahora mismo */
  open: boolean;
  /** Tramos del horario de hoy */
  today: [string, string][];
  /** Horas de recogida que se pueden elegir ahora */
  slots: Date[];
  /** Próxima apertura hoy, si ahora está cerrado */
  nextOpening: string | null;
}

/**
 * Solo se pide mientras el tramo del horario está abierto, y se recoge
 * dentro de ese mismo tramo: así la comanda que se imprime al momento
 * siempre es para dentro de un rato, no para la noche.
 */
export function orderingWindow(hours: WeeklyHours | null, prepMinutes: number, now = new Date()): OrderingWindow {
  const p = madridParts(now);
  const today = (hours?.[p.weekday] ?? []).slice().sort(([a], [b]) => a.localeCompare(b));
  const current = today.find(([o, c]) => toMinutes(o) <= p.minutes && p.minutes < toMinutes(c));
  const later = today.find(([o]) => toMinutes(o) > p.minutes);
  if (!current) return { open: false, today, slots: [], nextOpening: later?.[0] ?? null };

  const earliest = p.minutes + prepMinutes;
  const first = Math.ceil(earliest / SLOT_MINUTES) * SLOT_MINUTES;
  const slots: Date[] = [];
  for (let m = first; m <= toMinutes(current[1]); m += SLOT_MINUTES) slots.push(madridTime(now, m));
  return { open: slots.length > 0, today, slots, nextOpening: slots.length ? null : (later?.[0] ?? null) };
}

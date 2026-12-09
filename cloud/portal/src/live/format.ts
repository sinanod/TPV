// Textos del panel «Hoy»

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const madrid = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "numeric",
  hourCycle: "h23",
});

function madridParts(d: Date) {
  const parts = Object.fromEntries(madrid.formatToParts(d).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday as string, day: parts.day as string, month: parts.month as string, hour: Number(parts.hour) };
}

/** Saludo según la hora en España */
export function greeting(now: Date) {
  const { hour } = madridParts(now);
  if (hour >= 6 && hour < 14) return "Buenos días";
  if (hour >= 14 && hour < 21) return "Buenas tardes";
  return "Buenas noches";
}

/** «Martes, 9 de diciembre» */
export function longToday(now: Date) {
  const { weekday, day, month } = madridParts(now);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${day} de ${month}`;
}

/** «el martes pasado» (con artículo, para «vs. el martes pasado») */
export function sameDayLastWeek(now: Date) {
  const { weekday } = madridParts(now);
  return WEEKDAYS.includes(weekday) ? `el ${weekday} pasado` : "el mismo día de la semana pasada";
}

/** Tiempo que lleva abierta una mesa: «25 min», «1 h 05» */
export function elapsed(fromIso: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

const compact = new Intl.NumberFormat("es-ES", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });

/** Marcas del eje: «800», «1,5 mil», «12 mil» */
export const axisEuros = (n: number) => (n >= 1000 ? compact.format(n) : whole.format(n));

export const percent = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" });
export const percentPlain = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 0 });

export const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const MONTHS_LONG = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

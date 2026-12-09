export function euros(value: number) {
  return `${value.toFixed(2).replace(".", ",")} €`;
}

/** «12,5» o «12.50» → 12.5 (redondeado al céntimo); null si no es un número */
export function parseEuros(text: string): number | null {
  const n = Number(text.replace(",", ".").trim());
  if (!text.trim() || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function toInput(value: number) {
  return value.toFixed(2).replace(".", ",");
}

/** Parte de un reparto a partes iguales, redondeada hacia arriba al céntimo */
export function share(pending: number, ways: number) {
  return Math.ceil((pending / ways) * 100 - 1e-9) / 100;
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

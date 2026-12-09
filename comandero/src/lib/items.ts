import type { OrderLine } from "../types";

/**
 * Líneas iguales (mismo producto, precio y nota) juntas: «3 × Caña» aunque se
 * pidieran en rondas distintas. Lo elegido se reparte después entre ellas.
 */
export interface ItemGroup {
  key: string;
  name: string;
  note: string | null;
  unitCents: number;
  available: number;
  /** [id de línea, unidades sin pagar] */
  lines: [number, number][];
}

export function groupLines(lines: OrderLine[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  for (const l of lines) {
    const left = l.qty - (l.paidQty ?? 0);
    if (left <= 0) continue;
    const unitCents = Math.round(l.unitPrice * 100);
    const key = `${l.productId}|${unitCents}|${l.note ?? ""}`;
    const g = groups.get(key) ?? { key, name: l.product.name, note: l.note, unitCents, available: 0, lines: [] };
    g.available += left;
    g.lines.push([l.id, left]);
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function toItems(groups: ItemGroup[], selected: Record<string, number>) {
  const items: { lineId: number; qty: number }[] = [];
  for (const g of groups) {
    let left = Math.min(selected[g.key] ?? 0, g.available);
    for (const [lineId, available] of g.lines) {
      const qty = Math.min(left, available);
      left -= qty;
      if (qty > 0) items.push({ lineId, qty });
    }
  }
  return items;
}

export function selectionCents(groups: ItemGroup[], selected: Record<string, number>) {
  return groups.reduce((sum, g) => sum + g.unitCents * Math.min(selected[g.key] ?? 0, g.available), 0);
}

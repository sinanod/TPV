/** Cómo se nombra una comanda en tickets y listados: su mesa, o el número de pedido para recoger. */
export function orderLabel(o: {
  table: { number: number; zone: { name: string } } | null;
  onlineNumber?: number | null;
}) {
  return o.table ? `${o.table.zone.name} · Mesa ${o.table.number}` : `Recogida nº ${o.onlineNumber ?? "?"}`;
}

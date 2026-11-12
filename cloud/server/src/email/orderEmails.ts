import type { OrderItem } from "../onlineOrders/service";

// Emails del pedido online al cliente: confirmado, listo para recoger y
// cancelado (con la devolución). El ticket con el QR tributario llega aparte
// (es el mismo email que el de cualquier cobro con email).

export interface OrderEmailData {
  kind: "ORDER_CONFIRMED" | "ORDER_READY" | "ORDER_CANCELLED";
  restaurant: string;
  address: string;
  phone: string;
  pickupNote: string;
  number: number;
  customerName: string;
  pickupTime: string;
  items: OrderItem[];
  totalCents: number;
  trackingUrl: string;
  cancelReason: string | null;
  refundStatus: string | null;
  logo: Buffer | null;
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const euros = (cents: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);

export function renderOrderEmail(d: OrderEmailData) {
  const firstName = d.customerName.split(" ")[0];
  const content = {
    ORDER_CONFIRMED: {
      subject: `Pedido nº ${d.number} confirmado · ${d.restaurant}`,
      title: "¡Pedido confirmado!",
      lines: [
        `Hola, ${firstName}. ${d.restaurant} ya tiene tu pedido y lo está preparando.`,
        `Recógelo a las ${d.pickupTime}${d.address ? ` en ${d.address}` : ""}.`,
        ...(d.pickupNote ? [d.pickupNote] : []),
      ],
    },
    ORDER_READY: {
      subject: `Tu pedido nº ${d.number} está listo · ${d.restaurant}`,
      title: "Tu pedido está listo",
      lines: [`Hola, ${firstName}. Ya puedes pasar a recogerlo${d.address ? ` en ${d.address}` : ""}.`],
    },
    ORDER_CANCELLED: {
      subject: `Pedido nº ${d.number} cancelado · ${d.restaurant}`,
      title: "Tu pedido se ha cancelado",
      lines: [
        `Hola, ${firstName}. Lo sentimos: ${d.cancelReason ?? "el restaurante no ha podido preparar tu pedido"}.`,
        d.refundStatus === "FAILED"
          ? `No hemos podido devolverte el importe automáticamente: ${d.restaurant} se encargará de hacerlo.`
          : `Te devolvemos ${euros(d.totalCents)} en el mismo medio de pago (puede tardar unos días en aparecer).`,
      ],
    },
  }[d.kind];

  const contact = [d.phone && `Tel. ${d.phone}`, d.address].filter(Boolean).join(" · ");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:440px;margin:24px auto;background:#fff;border-radius:8px;padding:24px">
${d.logo ? `<p style="margin:0 0 12px;text-align:center"><img src="cid:logo" alt="${esc(d.restaurant)}" style="max-width:200px;max-height:100px"></p>` : ""}
<h1 style="font-size:20px;margin:0 0 4px">${esc(content.title)}</h1>
<p style="margin:0 0 12px;color:#555">Pedido nº ${d.number} · ${esc(d.restaurant)}</p>
${content.lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join("")}
<table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px">
${d.items.map((i) => `<tr><td style="padding:2px 0">${i.qty} × ${esc(i.name)}</td><td style="padding:2px 0;text-align:right;white-space:nowrap">${euros(i.unitCents * i.qty)}</td></tr>`).join("")}
<tr><td style="padding-top:6px;font-weight:bold;border-top:1px solid #ddd">Total</td><td style="padding-top:6px;text-align:right;font-weight:bold;border-top:1px solid #ddd">${euros(d.totalCents)}</td></tr>
</table>
<p style="margin:16px 0"><a href="${esc(d.trackingUrl)}" style="display:inline-block;background:#1f6f4a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px">Ver mi pedido</a></p>
${contact ? `<p style="margin:0;font-size:13px;color:#555">${esc(contact)}</p>` : ""}
</div></body></html>`;

  const text = [
    content.title,
    `Pedido nº ${d.number} · ${d.restaurant}`,
    "",
    ...content.lines,
    "",
    ...d.items.map((i) => `${i.qty} x ${i.name}  ${euros(i.unitCents * i.qty)}`),
    `Total: ${euros(d.totalCents)}`,
    "",
    `Ver mi pedido: ${d.trackingUrl}`,
    contact,
  ].join("\n");

  return {
    subject: content.subject,
    html,
    text,
    attachments: d.logo ? [{ filename: "logo.png", content: d.logo, cid: "logo" }] : [],
  };
}

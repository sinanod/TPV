// E2E: TPV local + nube como procesos reales, con AEAT (mTLS), SMTP e
// impresora de tickets simulados. Recorre vinculación, familias/impresoras,
// cobro dividido con email, factura VERI*FACTU enviada a la AEAT y pago desde
// el QR de la mesa aplicado en el TPV, pedidos online y servicios contratados
// (el operador activa módulos; licencia de TPV y de comanderos).
//
// Requisitos: PostgreSQL con el usuario tpv/tpv (como en cloud/server/.env),
// psql, dependencias instaladas en server/ y cloud/server/, y los
// certificados de prueba (se generan con `npm test` en cloud/server).
//
//   node scripts/e2e.mjs
//
// Usa la base de datos tpv_e2e (la borra y la crea) y los puertos 8095, 4005,
// 8444, 2527 y 9103. Los logs quedan en el directorio que imprime al empezar.
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "tpv-e2e-"));
console.log("Logs en", OUT);
const CERTS = `${ROOT}/cloud/server/test/.certs`;
if (!fs.existsSync(`${CERTS}/client.pfx`)) {
  console.error("Faltan los certificados de prueba: ejecuta antes `npm test` en cloud/server");
  process.exit(1);
}
const require = createRequire(`${ROOT}/cloud/server/package.json`);
const { SMTPServer } = require("smtp-server");
const { PNG } = require("pngjs");

const CLOUD = "http://127.0.0.1:8095";
const LOCAL = "http://127.0.0.1:4005";
const DB_URL = "postgresql://tpv:tpv@localhost:5432/tpv_e2e?schema=public";
const procs = [];
const log = (...a) => console.log("•", ...a);
let failures = 0;
const check = (ok, what) => {
  console.log(ok ? "  ✔" : "  ✘", what);
  if (!ok) failures++;
};

async function waitFor(fn, what, timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`Timeout esperando: ${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function api(base, method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text}`);
  return data;
}

function start(name, cwd, env) {
  const p = spawn("npx", ["tsx", "src/index.ts"], { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const file = fs.createWriteStream(`${OUT}/${name}.log`);
  p.stdout.pipe(file);
  p.stderr.pipe(file);
  procs.push(p);
  return p;
}

// ---------- Simuladores ----------
const aeatBodies = [];
const aeat = https.createServer(
  {
    key: fs.readFileSync(`${CERTS}/server.key`),
    cert: fs.readFileSync(`${CERTS}/server.pem`),
    ca: fs.readFileSync(`${CERTS}/ca.pem`),
    requestCert: true,
    rejectUnauthorized: true,
  },
  (req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      aeatBodies.push(body);
      const nif = body.match(/<sum1:NIF>([^<]+)</)[1];
      const own = [...body.matchAll(/<sf:IDFactura><sf:IDEmisorFactura>[^<]+<\/sf:IDEmisorFactura><sf:NumSerieFactura>([^<]+)<\/sf:NumSerieFactura><sf:FechaExpedicionFactura>([^<]+)</g)];
      const ns = 'xmlns:sfR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/RespuestaSuministro.xsd" xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd"';
      const lines = own
        .map(([, n, f]) => `<sfR:RespuestaLinea><sfR:IDFactura><sf:IDEmisorFactura>${nif}</sf:IDEmisorFactura><sf:NumSerieFactura>${n}</sf:NumSerieFactura><sf:FechaExpedicionFactura>${f}</sf:FechaExpedicionFactura></sfR:IDFactura><sfR:Operacion><sf:TipoOperacion>Alta</sf:TipoOperacion></sfR:Operacion><sfR:EstadoRegistro>Correcto</sfR:EstadoRegistro></sfR:RespuestaLinea>`)
        .join("");
      res.writeHead(200, { "Content-Type": "text/xml; charset=UTF-8" });
      res.end(
        `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><sfR:RespuestaRegFactuSistemaFacturacion ${ns}><sfR:CSV>A-E2ECSV000001</sfR:CSV><sfR:DatosPresentacion><sf:NIFPresentador>${nif}</sf:NIFPresentador><sf:TimestampPresentacion>2026-10-20T12:00:00+02:00</sf:TimestampPresentacion></sfR:DatosPresentacion><sfR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>X</sf:NombreRazon><sf:NIF>${nif}</sf:NIF></sf:ObligadoEmision></sfR:Cabecera><sfR:TiempoEsperaEnvio>1</sfR:TiempoEsperaEnvio><sfR:EstadoEnvio>Correcto</sfR:EstadoEnvio>${lines}</sfR:RespuestaRegFactuSistemaFacturacion></env:Body></env:Envelope>`,
      );
    });
  },
);
await new Promise((r) => aeat.listen(8444, "127.0.0.1", r));

const mails = [];
const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onData(stream, session, cb) {
    let data = "";
    stream.on("data", (c) => (data += c));
    stream.on("end", () => {
      mails.push({ to: session.envelope.rcptTo.map((r) => r.address), data });
      cb();
    });
  },
});
await new Promise((r) => smtp.listen(2527, "127.0.0.1", r));

const printed = [];
const printer = net.createServer((s) => {
  const chunks = [];
  s.on("data", (c) => chunks.push(c));
  s.on("end", () => printed.push(Buffer.concat(chunks)));
});
await new Promise((r) => printer.listen(9103, "127.0.0.1", r));

try {
  // ---------- Nube ----------
  log("Preparando la base de datos de la nube (tpv_e2e)");
  execSync(`psql "postgresql://tpv:tpv@localhost:5432/postgres" -c "DROP DATABASE IF EXISTS tpv_e2e" -c "CREATE DATABASE tpv_e2e"`, { stdio: "ignore" });
  const cloudEnv = {
    DATABASE_URL: DB_URL,
    PORT: "8095",
    JWT_SECRET: "e2e-secret",
    PUBLIC_BASE_URL: CLOUD,
    SIF_PRODUCER_NAME: "Software TPV SL",
    SIF_PRODUCER_NIF: "B12345674",
    PAYMENT_PROVIDER: "demo",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "2527",
    MAIL_FROM: "Tickets <tickets@tpv.test>",
    AEAT_ENDPOINT_OVERRIDE: "https://127.0.0.1:8444/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
    AEAT_EXTRA_CA_FILE: `${CERTS}/ca.pem`,
  };
  execSync("npx prisma migrate deploy", { cwd: `${ROOT}/cloud/server`, env: { ...process.env, ...cloudEnv }, stdio: "ignore" });
  // Alta con el plan básico (solo TPV); el resto lo contrata después el operador
  execSync(`npm run -s tenant -- create --name "Bar Pepe" --username barpepe --password contraseña-segura --demo`, {
    cwd: `${ROOT}/cloud/server`,
    env: { ...process.env, ...cloudEnv },
    stdio: "ignore",
  });
  execSync(`npm run -s operator -- create --username operadora --name "Operadora" --password operadora-segura-1`, {
    cwd: `${ROOT}/cloud/server`,
    env: { ...process.env, ...cloudEnv },
    stdio: "ignore",
  });
  start("cloud", `${ROOT}/cloud/server`, cloudEnv);
  await waitFor(() => fetch(`${CLOUD}/api/health`).then((r) => r.ok), "nube arrancada");

  const { token: portal } = await api(CLOUD, "POST", "/api/auth/login", { username: "barpepe", password: "contraseña-segura" });

  // ---------- Servicios contratados ----------
  log("Operador: el restaurante empieza solo con el TPV; se le contratan los demás servicios");
  const noQr = await fetch(`${CLOUD}/api/portal/settings/online-payments`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${portal}` },
    body: JSON.stringify({ enabled: true }),
  });
  check(noQr.status === 403, "sin «Pago en mesa» contratado no se puede activar el pago desde el móvil");
  const { token: operator } = await api(CLOUD, "POST", "/api/operator/login", { username: "operadora", password: "operadora-segura-1" });
  const tenantRow = (await api(CLOUD, "GET", "/api/operator/tenants", undefined, operator)).find((t) => t.username === "barpepe");
  const planned = await api(CLOUD, "PUT", `/api/operator/tenants/${tenantRow.id}/modules`, { modules: { tpv: 1, comandero: 1, pedidos_online: 1, pago_mesa: 1 } }, operator);
  check(planned.modules.comandero.quantity === 1 && planned.modules.pago_mesa.active, "plan: TPV, 1 comandero, pedidos online y pago en mesa");
  const plan = await api(CLOUD, "GET", "/api/portal/plan", undefined, portal);
  check(plan.modules.pedidos_online.active && plan.usage.tpv === 0, "el restaurante lo ve en «Mi plan»");
  log("Portal: impresoras de las familias apuntando a la impresora simulada");
  for (const p of (await api(CLOUD, "GET", "/api/portal/printers", undefined, portal)).printers) {
    await api(CLOUD, "PATCH", `/api/portal/printers/${p.id}`, { name: p.name, type: "NETWORK", address: "127.0.0.1", port: 9103, width: 80 }, portal);
  }
  const { printers } = await api(CLOUD, "GET", "/api/portal/printers", undefined, portal);
  const cocina = printers.find((p) => p.name === "Cocina");
  log("Portal: datos fiscales, certificado, VERI*FACTU (pruebas) y pago desde el móvil");
  await api(CLOUD, "PUT", "/api/portal/settings/business", { tradeName: "Bar Pepe", legalName: "BAR PEPE SL", nif: "B76543214", address: "C/ Mayor 1, Madrid", ticketFooter: "¡Gracias!", receiptPrinterId: cocina.id }, portal);
  await api(CLOUD, "PUT", "/api/portal/settings/certificate", { pfxBase64: fs.readFileSync(`${CERTS}/client.pfx`).toString("base64"), password: "secreto" }, portal);
  await api(CLOUD, "PUT", "/api/portal/settings/verifactu", { enabled: true, environment: "TEST", certificateKind: "PERSONAL" }, portal);
  await api(CLOUD, "PUT", "/api/portal/settings/online-payments", { enabled: true }, portal);

  // ---------- TPV local ----------
  log("TPV local: base de datos nueva y vinculación con la nube");
  const localEnv = { DATABASE_URL: `file:${OUT}/local.db`, PORT: "4005", JWT_SECRET: "e2e-local" };
  fs.rmSync(`${OUT}/local.db`, { force: true });
  execSync("npx prisma migrate deploy", { cwd: `${ROOT}/server`, env: { ...process.env, ...localEnv }, stdio: "ignore" });
  start("local", `${ROOT}/server`, localEnv);
  await waitFor(() => fetch(`${LOCAL}/api/health`).then((r) => r.ok), "TPV local arrancado");
  await api(LOCAL, "POST", "/api/setup/cloud/link", { cloudUrl: CLOUD, username: "barpepe", password: "contraseña-segura", deviceName: "PC barra" });
  const status = await api(LOCAL, "GET", "/api/setup/cloud");
  check(status.linked !== false, `vinculado (${JSON.stringify(status).slice(0, 120)}…)`);

  const secondTpv = await fetch(`${CLOUD}/api/sync/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "barpepe", password: "contraseña-segura", deviceName: "PC terraza" }),
  });
  check(secondTpv.status === 409, "con 1 TPV contratado no se puede vincular un segundo");

  const { token: waiter } = await api(LOCAL, "POST", "/api/auth/login", { pin: "0000" });

  // ---------- Licencia de comanderos ----------
  log("Comanderos: 1 contratado; el segundo móvil no entra hasta que se amplía el plan");
  const handheldLogin = (id, name) =>
    fetch(`${LOCAL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TPV-Client": "comandero-android", "X-TPV-Device": id, "X-TPV-Device-Name": encodeURIComponent(name) },
      body: JSON.stringify({ pin: "1111" }),
    });
  check((await handheldLogin("movil-ana-0001", "Móvil de Ana")).status === 200, "primer comandero: entra");
  const denied = await handheldLogin("movil-luis-0002", "Móvil de Luis");
  check(denied.status === 403 && /contratados \(1\)/.test((await denied.json()).error), "segundo comandero: sin licencia");
  await api(LOCAL, "POST", "/api/setup/cloud/sync");
  const reported = await waitFor(async () => {
    const d = await api(CLOUD, "GET", `/api/operator/tenants/${tenantRow.id}`, undefined, operator);
    return d.usage.comandero === 1 ? d : null;
  }, "comanderos informados a la nube", 20000);
  check(reported.devices[0].handhelds[0]?.name === "Móvil de Ana", "el operador ve el comandero en uso");
  await api(CLOUD, "PUT", `/api/operator/tenants/${tenantRow.id}/modules`, { modules: { tpv: 1, comandero: 2, pedidos_online: 1, pago_mesa: 1 } }, operator);
  // El TPV recibe el cambio en directo (config:updated)
  await waitFor(async () => ((await handheldLogin("movil-luis-0002", "Móvil de Luis")).status === 200 ? true : null), "licencia para el segundo comandero", 20000);
  check(true, "ampliado a 2 comanderos: el segundo móvil ya entra");
  const categories = await api(LOCAL, "GET", "/api/categories", undefined, waiter);
  check(categories.length === 3 && categories.every((c) => c.printerId), "carta y familias con impresora recibidas de la nube");
  const product = (name) => categories.flatMap((c) => c.products).find((p) => p.name === name);
  const zones = await api(LOCAL, "GET", "/api/zones", undefined, waiter);
  const [t1, t2] = zones.flatMap((z) => z.tables);

  // ---------- Cobro dividido en el TPV con email ----------
  log("Mesa A: comanda, envío a cocina/barra y cobro en dos partes con email");
  await api(LOCAL, "POST", `/api/tables/${t1.id}/open`, {}, waiter);
  let order = await api(LOCAL, "GET", `/api/orders/table/${t1.id}`, undefined, waiter);
  await api(LOCAL, "POST", `/api/orders/${order.id}/lines`, { lines: [{ productId: product("Caña").id, qty: 2 }, { productId: product("Patatas bravas").id, qty: 1 }] }, waiter);
  const sent = await api(LOCAL, "POST", `/api/orders/${order.id}/send`, {}, waiter);
  check(sent.prints.length === 2 && sent.prints.every((p) => p.ok), `comanda impresa en ${sent.prints.map((p) => p.printerName).join(" y ")}`);
  const p1 = await api(LOCAL, "POST", `/api/orders/${order.id}/payments`, { method: "CARD", amount: 5.45 }, waiter);
  check(p1.invoice === null && Math.abs(p1.order.pending - 5.45) < 0.001, "primer pago parcial: queda 5,45 €");
  const p2 = await api(LOCAL, "POST", `/api/orders/${order.id}/payments`, { method: "CASH", amount: 5.45, tendered: 20, email: "cliente@ejemplo.com" }, waiter);
  check(p2.invoice?.numSerie?.startsWith("T1-"), `factura ${p2.invoice?.numSerie}, cambio ${p2.change} €`);
  check(p2.receiptPrint?.ok === true, "ticket con QR impreso");

  await api(LOCAL, "POST", "/api/setup/cloud/sync");
  const inv = await waitFor(async () => {
    const list = await api(CLOUD, "GET", `/api/portal/invoices?from=${new Date(Date.now() - 864e5).toISOString()}&to=${new Date(Date.now() + 864e5).toISOString()}`, undefined, portal);
    const i = list.find((x) => x.numSerie === p2.invoice.numSerie);
    return i && i.aeatStatus === "CORRECT" ? i : null;
  }, "factura aceptada por la AEAT simulada", 40000);
  check(inv.aeatCsv === "A-E2ECSV000001", `AEAT: ${inv.aeatStatus}, CSV ${inv.aeatCsv}`);
  check(aeatBodies.some((b) => b.includes(`<sf:NumSerieFactura>${p2.invoice.numSerie}</sf:NumSerieFactura>`)), "el registro llegó a la AEAT por mTLS");
  const mail = await waitFor(async () => mails.find((m) => m.to.includes("cliente@ejemplo.com")), "email al cliente", 40000);
  check(/cid:qr-tributario/.test(mail.data) && mail.data.includes(p2.invoice.numSerie), "email del ticket con el QR tributario");

  // ---------- Diseño del ticket con logo ----------
  log("Portal: logo y diseño del ticket; ticket de prueba en el TPV");
  const logo = new PNG({ width: 240, height: 100 });
  for (let i = 0; i < 240 * 100; i++) {
    const black = (i % 240) < 120;
    logo.data.fill(black ? 0 : 255, i * 4, i * 4 + 3);
    logo.data[i * 4 + 3] = black ? 255 : 0;
  }
  await api(CLOUD, "PUT", "/api/portal/settings/ticket/logo", { pngBase64: PNG.sync.write(logo).toString("base64") }, portal);
  await api(CLOUD, "PUT", "/api/portal/settings/ticket", { showTradeName: false, headerText: "Tel. 910 000 000", footer: "¡Hasta pronto!", showTable: true, showWaiter: false, logoSize: 50, logoStyle: "THRESHOLD" }, portal);
  const jobsBefore = printed.length;
  const { results } = await api(CLOUD, "POST", "/api/portal/settings/ticket/test-print", {}, portal);
  check(results.length === 1 && results[0].ok, `ticket de prueba pedido desde el portal: ${JSON.stringify(results)}`);
  const sample = await waitFor(async () => (printed.length > jobsBefore ? printed.at(-1) : null), "ticket de prueba impreso");
  // 50 % de 576 puntos = 288 → 36 bytes por fila; 100·288/240 = 120 filas
  check(sample.includes(Buffer.from([0x1d, 0x76, 0x30, 0x00, 36, 0, 120, 0])), "el ticket de prueba lleva el logo como imagen de trama");
  check(sample.toString("latin1").includes("Hasta pronto") && sample.toString("latin1").includes("Tel. 910 000 000"), "con la cabecera y el pie configurados");

  // ---------- Pago desde el móvil del cliente ----------
  log("Mesa B: el cliente paga desde el QR de la mesa");
  await api(LOCAL, "POST", `/api/tables/${t2.id}/open`, {}, waiter);
  order = await api(LOCAL, "GET", `/api/orders/table/${t2.id}`, undefined, waiter);
  await api(LOCAL, "POST", `/api/orders/${order.id}/lines`, { lines: [{ productId: product("Tortilla española").id, qty: 1 }] }, waiter);
  await api(LOCAL, "POST", `/api/orders/${order.id}/send`, {}, waiter);
  await api(LOCAL, "POST", "/api/setup/cloud/sync");

  const qrs = await api(CLOUD, "GET", "/api/portal/tables/qr", undefined, portal);
  const label = `${zones.find((z) => z.tables.some((t) => t.id === t2.id)).name} · Mesa ${t2.number}`;
  const token = qrs.find((q) => q.label === label).url.split("/m/")[1];
  const bill = await waitFor(async () => {
    const b = await api(CLOUD, "GET", `/api/public/tables/${token}`);
    return b.bill?.pendingCents > 0 ? b : null;
  }, "cuenta visible desde el móvil");
  check(bill.bill.pendingCents === 700, `el móvil ve la cuenta: ${bill.bill.pendingCents / 100} €`);
  // El cliente elige lo que ha tomado (la tortilla): el importe lo calcula la nube
  const tortilla = bill.bill.lines.find((l) => l.name === "Tortilla española");
  check(tortilla?.lineId != null && tortilla.availableQty === 1, "el móvil puede elegir los artículos de la cuenta");
  const pay = await api(CLOUD, "POST", `/api/public/tables/${token}/payments`, {
    items: [{ lineId: tortilla.lineId, qty: 1 }],
    email: "movil@ejemplo.com",
  });
  check(pay.amountCents === 700, `importe calculado por la nube: ${pay.amountCents / 100} €`);
  await api(CLOUD, "POST", `/api/public/payments/${pay.paymentId}/demo/confirm`);

  const closed = await waitFor(async () => {
    const r = await fetch(`${LOCAL}/api/orders/table/${t2.id}`, { headers: { Authorization: `Bearer ${waiter}` } });
    return r.status === 404 ? true : null;
  }, "el TPV local aplica el pago online y cierra la mesa", 20000);
  check(closed, "el TPV local registró el pago móvil y cerró la mesa");
  const paidOrder = await api(LOCAL, "GET", `/api/orders/${order.id}`, undefined, waiter);
  check(
    paidOrder.lines[0].paidQty === 1 && paidOrder.payments[0].items.length === 1,
    "el TPV registró el pago móvil con el artículo elegido",
  );
  const invoices = await api(LOCAL, "GET", "/api/invoices", undefined, waiter);
  check(invoices.length === 2, `facturas en el TPV local: ${invoices.map((i) => i.numSerie).join(", ")}`);
  await api(LOCAL, "POST", "/api/setup/cloud/sync");
  const pm = await waitFor(async () => {
    const list = await api(CLOUD, "GET", "/api/public/payments/" + pay.paymentId);
    return list.registeredByRestaurant ? list : null;
  }, "pago móvil marcado como registrado en la nube", 20000);
  check(pm.status === "SUCCEEDED" && pm.refundCents === 0, `pago móvil en la nube: ${pm.status}, registrado por el TPV`);
  const mobileMail = await waitFor(async () => mails.find((m) => m.to.includes("movil@ejemplo.com")), "email del pago móvil", 40000);
  check(mobileMail.data.includes("cid:logo"), "email del ticket al cliente que pagó desde el móvil, con el logo");
  // ---------- Pedido online para recoger ----------
  log("Pedido online: el cliente pide desde la web del restaurante");
  const allDay = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, [["00:00", "23:59"]]]));
  const ordersSettings = await api(CLOUD, "PUT", "/api/portal/settings/online-orders", { enabled: true, prepMinutes: 15, hours: allDay, pickupNote: "Pasa por la barra" }, portal);
  const slug = ordersSettings.onlineOrders.slug;
  const menu = await waitFor(async () => {
    const m = await api(CLOUD, "GET", `/api/public/r/${slug}`);
    return m.ordering.accepting ? m : null;
  }, "la web acepta pedidos (TPV conectado)");
  const menuProduct = (name) => menu.menu.flatMap((c) => c.products).find((p) => p.name === name);
  check(!menuProduct("Caña") && menuProduct("Patatas bravas")?.allergens.includes("huevos"), "carta online con alérgenos (la caña no se vende para llevar)");
  const placeOrder = async (email) => {
    // Horas de recogida al momento: la primera caduca cada 15 minutos
    const { ordering } = await api(CLOUD, "GET", `/api/public/r/${slug}`);
    const created = await api(CLOUD, "POST", `/api/public/r/${slug}/orders`, {
      items: [
        { productId: menuProduct("Patatas bravas").id, qty: 2 },
        { productId: menuProduct("Agua").id, qty: 1 },
      ],
      name: "Lucía Pérez",
      phone: "600 123 456",
      email,
      notes: "Sin picante",
      pickupAt: ordering.slots[0],
    });
    const paymentId = created.redirectUrl.split("/pago-demo/")[1];
    await api(CLOUD, "POST", `/api/public/payments/${paymentId}/demo/confirm`);
    return created;
  };
  const jobsBeforeOrder = printed.length;
  const placed = await placeOrder("lucia@ejemplo.com");
  check(placed.totalCents === 1450, `pedido nº ${placed.number} pagado: ${placed.totalCents / 100} €`);
  const localOrder = await waitFor(async () => {
    const list = await api(LOCAL, "GET", "/api/online-orders", undefined, waiter);
    return list.orders.find((o) => o.number === placed.number && o.invoice) ?? null;
  }, "el TPV recibe el pedido, imprime la comanda y emite la factura", 30000);
  check(localOrder.fulfillment === "RECEIVED", `TPV: pedido nº ${localOrder.number} con factura ${localOrder.invoice}`);
  await waitFor(async () => printed.length >= jobsBeforeOrder + 2, "comanda y ticket impresos");
  const kitchenJob = printed.slice(jobsBeforeOrder).find((b) => b.toString("latin1").includes("PEDIDO ONLINE"));
  check(kitchenJob?.toString("latin1").includes("RECOGER"), "comanda en cocina con «PEDIDO ONLINE» y hora de recogida");
  const tracking = async (token) => api(CLOUD, "GET", `/api/public/orders/${token}`);
  await waitFor(async () => (await tracking(placed.orderToken)).status === "ACCEPTED", "pedido aceptado en la nube");
  await waitFor(async () => mails.find((m) => m.to.includes("lucia@ejemplo.com") && m.data.includes("confirmado")), "email de pedido confirmado", 40000);
  check(true, "email al cliente: pedido confirmado");

  await api(LOCAL, "POST", `/api/online-orders/${localOrder.id}/ready`, {}, waiter);
  await waitFor(async () => (await tracking(placed.orderToken)).status === "READY", "estado listo en la nube");
  await waitFor(async () => mails.find((m) => m.to.includes("lucia@ejemplo.com") && m.data.includes("listo")), "email de pedido listo", 40000);
  check(true, "email al cliente: pedido listo para recoger");
  await api(LOCAL, "POST", `/api/online-orders/${localOrder.id}/picked-up`, {}, waiter);
  await waitFor(async () => (await tracking(placed.orderToken)).status === "PICKED_UP", "recogido");
  check(true, "pedido recogido");

  log("Pedido online cancelado por el restaurante: rectificativa R5 y devolución");
  const second = await placeOrder("raul@ejemplo.com");
  const secondLocal = await waitFor(async () => {
    const list = await api(LOCAL, "GET", "/api/online-orders", undefined, waiter);
    return list.orders.find((o) => o.number === second.number && o.invoice) ?? null;
  }, "segundo pedido en el TPV", 30000);
  const cancelled = await api(LOCAL, "POST", `/api/online-orders/${secondLocal.id}/cancel`, { reason: "Se nos han acabado las bravas" }, waiter);
  check(/^R-T1-/.test(cancelled.rectification), `rectificativa ${cancelled.rectification}`);
  await api(LOCAL, "POST", "/api/setup/cloud/sync");
  const cancelledView = await waitFor(async () => {
    const t = await tracking(second.orderToken);
    return t.status === "CANCELLED" && t.refundStatus === "DONE" ? t : null;
  }, "cancelado y devuelto en la nube", 30000);
  check(cancelledView.cancelReason === "Se nos han acabado las bravas", "el cliente ve el motivo y la devolución");
  await waitFor(async () => mails.find((m) => m.to.includes("raul@ejemplo.com") && m.data.includes("cancelado")), "email de cancelación", 40000);
  check(true, "email al cliente: pedido cancelado y dinero devuelto");
  const r5 = await waitFor(async () => {
    const list = await api(CLOUD, "GET", `/api/portal/invoices?from=${new Date(Date.now() - 864e5).toISOString()}&to=${new Date(Date.now() + 864e5).toISOString()}`, undefined, portal);
    const inv = list.find((i) => i.numSerie === cancelled.rectification);
    return inv?.aeatStatus === "CORRECT" ? inv : null;
  }, "rectificativa aceptada por la AEAT simulada", 40000);
  check(r5.type === "R5" && r5.totalCents === -1450, `AEAT: rectificativa ${r5.numSerie} ${r5.totalCents / 100} € ${r5.aeatStatus}`);
  check(aeatBodies.some((b) => b.includes("<sf:TipoFactura>R5</sf:TipoFactura>")), "el registro R5 llegó a la AEAT por mTLS");

  check(printed.length >= 5, `trabajos recibidos por la impresora simulada: ${printed.length}`);
} catch (e) {
  failures++;
  console.error("✘", e.message);
} finally {
  for (const p of procs) {
    try {
      process.kill(-p.pid);
    } catch {}
  }
  aeat.close();
  smtp.close();
  printer.close();
  console.log(failures ? `\nE2E con ${failures} fallo(s)` : "\nE2E OK");
  setTimeout(() => process.exit(failures ? 1 : 0), 1500);
}

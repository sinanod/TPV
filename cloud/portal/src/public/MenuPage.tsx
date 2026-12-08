import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { euros, MenuProduct, MenuView, pickupTime, publicApi, PublicError, telHref } from "./api";

const REFRESH_MS = 60_000;
const MAX_QTY = 50;

type Cart = Record<string, number>;
/** Datos del cliente: se guardan aquí para no perderlos al volver a la carta */
type Details = { pickupAt: string; name: string; phone: string; email: string; notes: string };
const NO_DETAILS: Details = { pickupAt: "", name: "", phone: "", email: "", notes: "" };
type CartLine = { product: MenuProduct; qty: number };

// El carrito sobrevive a recargar la página o volver de un pago cancelado
const cartKey = (slug: string) => `tpv-pedidos:carrito:${slug}`;
function loadCart(slug: string): Cart {
  try {
    const raw = sessionStorage.getItem(cartKey(slug));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        ([, q]) => typeof q === "number" && Number.isInteger(q) && q > 0 && q <= MAX_QTY,
      ),
    ) as Cart;
  } catch {
    return {};
  }
}
function saveCart(slug: string, cart: Cart) {
  try {
    if (Object.keys(cart).length) sessionStorage.setItem(cartKey(slug), JSON.stringify(cart));
    else sessionStorage.removeItem(cartKey(slug));
  } catch {
    /* sin almacenamiento (modo privado): el carrito vive solo en memoria */
  }
}

/** Lleva al pago a toda la ventana, también si la carta está incrustada en la web del restaurante. */
function goTop(url: string) {
  try {
    if (window.top && window.top !== window.self) {
      window.top.location.href = url;
      return;
    }
  } catch {
    /* el navegador no deja navegar la ventana de fuera */
  }
  window.location.href = url;
}

function todayText(today: [string, string][]) {
  if (!today.length) return "Hoy no hay horario de pedidos.";
  const ranges = today.map(([a, b]) => `${a}–${b}`);
  return `Hoy: ${ranges.length > 1 ? `${ranges.slice(0, -1).join(", ")} y ${ranges[ranges.length - 1]}` : ranges[0]}`;
}

export function MenuPage({ slug, embed }: { slug: string; embed: boolean }) {
  const [view, setView] = useState<MenuView | null>(null);
  const [error, setError] = useState<PublicError | null>(null);
  const [cart, setCart] = useState<Cart>(() => loadCart(slug));
  const [step, setStep] = useState<"menu" | "checkout">("menu");
  const [details, setDetails] = useState<Details>(NO_DETAILS);
  const rootRef = useRef<HTMLDivElement>(null);
  const checkoutTitle = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      const next = await publicApi.menu(slug);
      setView(next);
      setError(null);
      return next;
    } catch (e) {
      setError(e as PublicError);
      return null;
    }
  }, [slug]);

  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (view) document.title = `${view.restaurant.name} · Pedir para recoger`;
  }, [view?.restaurant.name]);

  // Incrustada en otra web: fondo transparente y avisar de la altura para ajustar el iframe
  useEffect(() => {
    if (!embed) return;
    document.documentElement.classList.add("c-embed");
    const root = rootRef.current;
    if (!root || window.parent === window || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const post = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height === last) return;
      last = height;
      window.parent.postMessage({ type: "tpv-pedidos:height", height }, "*");
    };
    const observer = new ResizeObserver(post);
    observer.observe(root);
    post();
    return () => observer.disconnect();
  }, [embed, view === null]);

  const products = useMemo(() => {
    const map = new Map<string, MenuProduct>();
    for (const family of view?.menu ?? []) for (const p of family.products) map.set(p.id, p);
    return map;
  }, [view]);

  // Lo que ya no se vende sale del carrito
  useEffect(() => {
    if (!view) return;
    setCart((c) => {
      const kept = Object.fromEntries(Object.entries(c).filter(([id]) => products.has(id)));
      return Object.keys(kept).length === Object.keys(c).length ? c : kept;
    });
  }, [view, products]);

  useEffect(() => saveCart(slug, cart), [slug, cart]);

  const lines: CartLine[] = Object.entries(cart)
    .filter(([id, qty]) => qty > 0 && products.has(id))
    .map(([id, qty]) => ({ product: products.get(id)!, qty }));
  const totalCents = lines.reduce((s, l) => s + l.product.priceCents * l.qty, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);

  const change = (id: string, delta: number) =>
    setCart((c) => {
      const qty = Math.max(0, Math.min(MAX_QTY, (c[id] ?? 0) + delta));
      const next = { ...c };
      if (qty) next[id] = qty;
      else delete next[id];
      return next;
    });

  function goCheckout() {
    setStep("checkout");
    load();
  }

  useEffect(() => {
    if (step === "checkout") {
      checkoutTitle.current?.focus();
      checkoutTitle.current?.scrollIntoView({ block: "start" });
    } else if (!embed) window.scrollTo({ top: 0 });
  }, [step, embed]);

  useEffect(() => {
    if (step === "checkout" && view && !lines.length) setStep("menu");
  }, [step, view, lines.length]);

  if (!view) {
    return (
      <div ref={rootRef} className="c-page">
        <div className="c-card c-center" role={error ? "alert" : "status"}>
          {error?.status === 404 ? (
            <>
              <h1>No encontramos este restaurante</h1>
              <p className="c-muted">Revisa la dirección o pide al restaurante el enlace correcto.</p>
            </>
          ) : error ? (
            <>
              <p>{error.message}</p>
              <button className="c-btn" onClick={load}>
                Reintentar
              </button>
            </>
          ) : (
            <p className="c-muted">Cargando la carta…</p>
          )}
        </div>
      </div>
    );
  }

  const { restaurant: r, ordering } = view;

  return (
    <div ref={rootRef} className={`c-shop${embed ? " embed" : ""}`}>
      {!embed && (
        <header className="c-header c-shop-header">
          {r.logoUrl && <img className="c-logo" src={r.logoUrl} alt="" />}
          <h1>{r.name}</h1>
          <p className="c-sub-title">Pedidos para recoger en el local</p>
          {(r.address || r.phone) && (
            <p className="c-contact">
              {r.address && <span>{r.address}</span>}
              {r.phone && (
                <a href={telHref(r.phone)} aria-label={`Llamar al ${r.phone}`}>
                  {r.phone}
                </a>
              )}
            </p>
          )}
        </header>
      )}

      <div
        className={`c-banner ${ordering.accepting ? "open" : "closed"}`}
        role="status"
        aria-live="polite"
        data-testid="ordering-banner"
      >
        <span className="c-banner-dot" aria-hidden="true" />
        <div>
          <strong>
            {ordering.accepting
              ? `Abierto · recogida desde las ${pickupTime(ordering.slots[0])}`
              : (ordering.reason ?? "Ahora no aceptamos pedidos")}
          </strong>
          <span>{todayText(ordering.today)}</span>
        </div>
      </div>
      {error && <p className="c-offline">Sin conexión. Reintentando…</p>}

      <div className="c-shop-grid">
        <main className="c-shop-main">
          {step === "menu" ? (
            <>
              {view.menu.length > 1 && (
                <nav className="c-families" aria-label="Familias de la carta">
                  {view.menu.map((f) => (
                    <a key={f.id} href={`#familia-${f.id}`}>
                      {f.name}
                    </a>
                  ))}
                </nav>
              )}
              {view.menu.length === 0 && (
                <section className="c-card c-center">
                  <h2>La carta online está vacía</h2>
                  <p className="c-muted">Este restaurante aún no ha puesto productos a la venta online.</p>
                </section>
              )}
              {view.menu.map((family) => (
                <section
                  key={family.id}
                  id={`familia-${family.id}`}
                  className="c-family"
                  aria-labelledby={`familia-${family.id}-t`}
                >
                  <h2 id={`familia-${family.id}-t`}>{family.name}</h2>
                  <ul className="c-products">
                    {family.products.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        qty={cart[p.id] ?? 0}
                        allergenNames={view.allergens}
                        onChange={(d) => change(p.id, d)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              <p className="c-foot">
                Los alérgenos de cada plato son los 14 de declaración obligatoria. Si tienes una alergia o intolerancia,
                consulta al restaurante antes de pedir{r.phone ? ` (${r.phone})` : ""}.
              </p>
              {count > 0 && (
                <div className="c-cartbar">
                  <button className="c-btn primary" onClick={goCheckout} data-testid="cartbar">
                    <span>
                      Ver mi pedido · {count} {count === 1 ? "producto" : "productos"}
                    </span>
                    <span aria-live="polite">{euros(totalCents)}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="c-checkout-step">
              <button className="c-link-btn" onClick={() => setStep("menu")}>
                ← Seguir pidiendo
              </button>
              <h2 ref={checkoutTitle} tabIndex={-1} className="c-step-title">
                Finalizar pedido
              </h2>
              <div className="c-only-mobile">
                <CartSummary lines={lines} totalCents={totalCents} onChange={change} />
              </div>
              <CheckoutForm
                slug={slug}
                view={view}
                lines={lines}
                totalCents={totalCents}
                details={details}
                setDetails={setDetails}
                onStale={load}
                onDone={() => {
                  saveCart(slug, {});
                }}
              />
            </div>
          )}
        </main>

        <aside className="c-shop-aside c-only-desktop">
          <CartSummary
            lines={lines}
            totalCents={totalCents}
            onChange={change}
            action={
              step === "menu" ? (
                <button className="c-btn primary" disabled={!count} onClick={goCheckout}>
                  {count ? "Continuar" : "Añade productos"}
                </button>
              ) : null
            }
          />
          {r.pickupNote && step === "menu" && (
            <div className="c-card c-note">
              <h2>Cómo recoger</h2>
              <p>{r.pickupNote}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ProductCard({
  product: p,
  qty,
  allergenNames,
  onChange,
}: {
  product: MenuProduct;
  qty: number;
  allergenNames: Record<string, string>;
  onChange: (delta: number) => void;
}) {
  const names = p.allergens.map((a) => allergenNames[a] ?? a);
  return (
    <li className={`c-product${qty ? " in-cart" : ""}`} data-testid={`product-${p.name}`}>
      <div className="c-product-top">
        <div className="c-product-info">
          <h3>{p.name}</h3>
          {p.description && <p className="c-desc">{p.description}</p>}
          <p className="c-allergens">
            <span className="c-allergens-label">Alérgenos:</span>{" "}
            {names.length ? (
              names.map((n) => (
                <span key={n} className="c-chip">
                  {n}
                </span>
              ))
            ) : (
              <span className="c-chip none">Ninguno</span>
            )}
          </p>
        </div>
        {p.imageUrl && <img className="c-product-img" src={p.imageUrl} alt="" loading="lazy" />}
      </div>
      <div className="c-product-foot">
        <strong className="c-price">{euros(p.priceCents)}</strong>
        <Stepper name={p.name} qty={qty} onChange={onChange} />
      </div>
    </li>
  );
}

function Stepper({ name, qty, onChange, small }: { name: string; qty: number; onChange: (d: number) => void; small?: boolean }) {
  if (!qty) {
    return (
      <button className="c-add" onClick={() => onChange(1)} aria-label={`Añadir ${name}`}>
        Añadir
      </button>
    );
  }
  return (
    <div className={`c-stepper${small ? " small" : " compact"}`} role="group" aria-label={`Cantidad de ${name}`}>
      <button type="button" aria-label={`Quitar una unidad de ${name}`} onClick={() => onChange(-1)}>
        −
      </button>
      <span aria-live="polite" aria-atomic="true">
        {qty}
      </span>
      <button type="button" aria-label={`Añadir otra unidad de ${name}`} disabled={qty >= MAX_QTY} onClick={() => onChange(1)}>
        +
      </button>
    </div>
  );
}

function CartSummary({
  lines,
  totalCents,
  onChange,
  action,
}: {
  lines: CartLine[];
  totalCents: number;
  onChange: (id: string, delta: number) => void;
  action?: ReactNode;
}) {
  return (
    <section className="c-card c-cart" aria-label="Tu pedido">
      <h2>Tu pedido</h2>
      {lines.length === 0 ? (
        <p className="c-muted">Aún no has añadido nada. Elige en la carta.</p>
      ) : (
        <ul className="c-cart-lines">
          {lines.map(({ product: p, qty }) => (
            <li key={p.id}>
              <span className="c-name">{p.name}</span>
              <Stepper name={p.name} qty={qty} onChange={(d) => onChange(p.id, d)} small />
              <span className="c-amount">{euros(p.priceCents * qty)}</span>
            </li>
          ))}
        </ul>
      )}
      <dl className="c-totals">
        <div className="c-pending">
          <dt>Total</dt>
          <dd aria-live="polite" data-testid="cart-total">
            {euros(totalCents)}
          </dd>
        </div>
      </dl>
      {action}
    </section>
  );
}

function CheckoutForm({
  slug,
  view,
  lines,
  totalCents,
  details,
  setDetails,
  onStale,
  onDone,
}: {
  slug: string;
  view: MenuView;
  lines: CartLine[];
  totalCents: number;
  details: Details;
  setDetails: (update: (d: Details) => Details) => void;
  onStale: () => Promise<unknown>;
  onDone: () => void;
}) {
  const { ordering, restaurant: r } = view;
  const { pickupAt, name, phone, email, notes } = details;
  const field = (key: keyof Details) => (value: string) => setDetails((d) => ({ ...d, [key]: value }));
  const setPickupAt = field("pickupAt");
  const setName = field("name");
  const setPhone = field("phone");
  const setEmail = field("email");
  const setNotes = field("notes");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [redirect, setRedirect] = useState<string | null>(null);

  // Si la hora elegida deja de ofrecerse (ha pasado el tiempo), se propone la primera
  useEffect(() => {
    if (!ordering.slots.includes(pickupAt)) setPickupAt(ordering.slots[0] ?? "");
  }, [ordering.slots, pickupAt]);

  const canPay = ordering.accepting && lines.length > 0 && !!pickupAt && !busy && !redirect;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canPay) return;
    setBusy(true);
    setError(null);
    try {
      const res = await publicApi.createOrder(slug, {
        items: lines.map((l) => ({ productId: l.product.id, qty: l.qty })),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        notes: notes.trim() || undefined,
        pickupAt,
      });
      onDone();
      setRedirect(res.redirectUrl);
      goTop(res.redirectUrl);
    } catch (err) {
      const status = (err as PublicError).status;
      setError((err as Error).message);
      // Cerrado, hora pasada o producto agotado: la carta ha cambiado
      if (status === 409) await onStale();
      setBusy(false);
    }
  }

  return (
    <form className="c-card c-checkout-form" onSubmit={submit} aria-label="Datos del pedido">
      {!ordering.accepting && (
        <p className="c-closed-note" role="alert">
          {ordering.reason ?? "Ahora no aceptamos pedidos"}
        </p>
      )}

      <label className="c-field">
        Hora de recogida
        <select
          value={pickupAt}
          onChange={(e) => setPickupAt(e.target.value)}
          required
          disabled={!ordering.slots.length}
          data-testid="pickup-select"
        >
          {ordering.slots.length === 0 && <option value="">Sin horas disponibles</option>}
          {ordering.slots.map((s, i) => (
            <option key={s} value={s}>
              {pickupTime(s)}
              {i === 0 ? " (lo antes posible)" : ""}
            </option>
          ))}
        </select>
        <span className="c-hint">Hoy, en el local{r.address ? `: ${r.address}` : ""}.</span>
      </label>

      <label className="c-field">
        Nombre
        <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" />
      </label>
      <label className="c-field">
        Teléfono
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
          pattern="\+?[0-9 ]{9,20}"
          title="Un teléfono de al menos 9 cifras"
          autoComplete="tel"
          inputMode="tel"
          placeholder="600 000 000"
        />
      </label>
      <label className="c-field">
        Email
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          maxLength={200}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          placeholder="tu@email.com"
          aria-describedby="email-hint"
        />
        <span className="c-hint" id="email-hint">
          Te enviaremos la confirmación y un aviso cuando esté listo.
        </span>
      </label>
      <label className="c-field">
        Notas para la cocina (opcional)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={300}
          rows={2}
          placeholder="Sin cebolla, cubiertos…"
        />
      </label>

      <div className="c-allergen-notice" role="note">
        <strong>Alergias e intolerancias</strong>
        <p>
          Junto a cada plato tienes los alérgenos que contiene. Si tienes una alergia, indícalo en las notas y, ante
          cualquier duda, llama al restaurante antes de pedir
          {r.phone ? (
            <>
              : <a href={telHref(r.phone)}>{r.phone}</a>
            </>
          ) : null}
          .
        </p>
      </div>
      {r.pickupNote && (
        <div className="c-pickup-note">
          <strong>Cómo recoger</strong>
          <p>{r.pickupNote}</p>
        </div>
      )}
      {ordering.demo && <p className="c-demo-note">Modo demostración: no se cobra nada.</p>}

      {error && (
        <p className="c-error" role="alert">
          {error}
        </p>
      )}
      {redirect ? (
        <p className="c-muted c-center-text" role="status">
          Abriendo el pago… Si no se abre, <a href={redirect} target="_top">pulsa aquí para pagar</a>.
        </p>
      ) : (
        <button className="c-btn primary" disabled={!canPay} data-testid="pay-button">
          {busy ? "Abriendo el pago…" : `Pagar ${euros(totalCents)}`}
        </button>
      )}
      <p className="c-hint c-center-text">
        Pago seguro online. Al pagar, el pedido llega directamente a la cocina.
      </p>
    </form>
  );
}

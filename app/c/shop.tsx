"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  ArrowLeft,
  ShoppingBag,
  Truck,
  Video,
  ShieldCheck,
  Plus,
  Minus,
  X,
  Leaf,
  Search,
  Globe2,
  UserRound,
} from "lucide-react";
import type { Store } from "@/lib/partners/store";
import { formatCurrency as usd } from "@/lib/products/catalog";
import { US_STATE_OPTIONS } from "@/lib/locations/us-states";
import { reviewCart, checkoutCart } from "./actions";
import { storePath } from "./store-path";
import { PaidVisit, RefreshStatus } from "./consultation";
import styles from "./shop.module.css";

type Item = Store["items"][number];
type Quote = { subtotalCents: number; discountCents: number; totalCents: number; ready: boolean };
function photo(p: Item) {
  if (p.image && /^(https:\/\/|\/(?!\/))/.test(p.image)) return p.image;
  const key = /hair|skin/i.test(p.category)
    ? "hair"
    : /weight|metabolic/i.test(p.category)
      ? "movement"
      : /focus|cognitive/i.test(p.category)
        ? "focus"
        : /longevity/i.test(p.category)
          ? "longevity"
          : "balance";
  return "/rx/wellness/" + key + "-v1.webp";
}

export function Shop({
  store: s,
  result,
  accounts,
  visitOrder,
  bag,
  profile,
}: {
  bag: boolean;
  profile: { email: string; firstName: string; lastName: string } | null;
  accounts: boolean;
  visitOrder: string | null;
  store: Store;
  result: "paid" | "pending" | "cancelled" | null;
}) {
  const [lang, setLang] = useState(s.language);
  const es = lang === "es";
  const t = (en: string, sp: string) => (es ? sp : en);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Record<string, number>>({});
  const [product, setProduct] = useState<Item | null>(null);
  const [screen, setScreen] = useState<"bag" | "contact" | "details">("bag");
  const [state, setState] = useState("");
  const [coupon, setCoupon] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef("");
  const rows = s.items.filter((p) => items[p.id] > 0);
  const count = rows.reduce((n, p) => n + items[p.id], 0);
  const subtotal = rows.reduce((n, p) => n + p.price * items[p.id], 0);
  const categories = [...new Set(s.items.map((p) => p.category))];
  const filtered = s.items.filter(
    (p) =>
      (!category || p.category === category) && p.title.toLowerCase().includes(search.toLowerCase().trim()),
  );
  const cartKey = "gvh-bag-" + s.code;
  function save(bag: Record<string, number>) {
    setItems(bag);
    setQuote(null);
    setError("");
    key.current = "";
    try {
      sessionStorage.removeItem(cartKey + "-request");
      sessionStorage.setItem(cartKey, JSON.stringify(bag));
    } catch {}
  }
  useEffect(() => {
    try {
      if (result === "paid") {
        sessionStorage.removeItem(cartKey + "-request");
        sessionStorage.removeItem(cartKey);
        setItems({});
        return;
      }
      const old = JSON.parse(sessionStorage.getItem(cartKey) ?? "{}");
      const valid: Record<string, number> = {};
      for (const p of s.items)
        if (Number.isInteger(old[p.id]) && old[p.id] > 0 && old[p.id] <= 99) valid[p.id] = old[p.id];
      setItems(valid);
      if (bag && Object.keys(valid).length && !dialog.current?.open) dialog.current?.showModal();
    } catch {}
  }, [cartKey, result, s.items, bag]);
  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [screen]);
  function open(item?: Item) {
    if (busy) return;
    setProduct(item ?? null);
    setScreen(item ? "details" : "bag");
    setError("");
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  function change(p: Item, amount: number) {
    save({ ...items, [p.id]: Math.min(99, Math.max(0, (items[p.id] || 0) + amount)) });
  }
  function data() {
    return {
      code: s.code,
      revision: s.revision,
      state,
      couponCode: coupon,
      selectedItems: rows.map((p) => ({ productId: p.id, quantity: items[p.id] })),
    };
  }
  const messages: Record<string, string> = {
    identity: t(
      "Please use your original store and verified customer account, or contact support.",
      "Usa tu tienda original y tu cuenta verificada o contacta a soporte.",
    ),
    fields: t("Check your details and ZIP code.", "Revisa tus datos y código postal."),
    catalog_changed: t(
      "Prices changed. Refresh and review your bag.",
      "Los precios cambiaron. Actualiza la página y revisa tu carrito.",
    ),
    catalog_state: t("Delivery is unavailable in this state.", "No hay envíos a este estado."),
    invalid_discount: t("Check your discount code.", "Revisa el código de descuento."),
    discount_not_applicable: t(
      "This discount cannot be applied to these items.",
      "Este descuento no aplica a estos productos.",
    ),
  };
  async function review() {
    setBusy(true);
    setError("");
    setQuote(null);
    try {
      const res = await reviewCart(data());
      if ("error" in res) setError(res.error);
      else if (res.quote.subtotalCents !== subtotal) setError("catalog_changed");
      else {
        setQuote(res.quote);
        setScreen("contact");
      }
    } catch {
      setError("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function pay(form: FormData) {
    if (busy || !quote?.ready) return;
    setBusy(true);
    setError("");
    try {
      try {
        key.current ||= sessionStorage.getItem(cartKey + "-request") ?? "";
      } catch {}
      key.current ||= crypto.randomUUID();
      try {
        sessionStorage.setItem(cartKey + "-request", key.current);
      } catch {}
      const res = await checkoutCart({
        ...Object.fromEntries(form),
        lang,
        ...data(),
        accepted: form.has("accepted"),
        requestId: key.current,
        reviewedTotal: quote.totalCents,
      });
      if ("url" in res) {
        window.location.assign(res.url);
        return;
      }
      setError(res.error);
    } catch {
      setError("unavailable");
    } finally {
      setBusy(false);
    }
  }
  const accountUrl = storePath(s.code, lang, s.custom) + "&account=1";
  const myOrders = t("My orders", "Mis pedidos");
  const label = t("Shopping bag", "Carrito");
  const add = t("Add to bag", "Añadir al carrito");
  const close = t("Close", "Cerrar");
  const total = (
    <div className={styles.total}>
      {quote?.discountCents ? (
        <p>
          {t("Discount", "Descuento")}
          <span>−{usd(quote.discountCents)}</span>
        </p>
      ) : null}
      <p>
        <b>Total</b>
        <strong>{usd(quote?.totalCents ?? subtotal)}</strong>
      </p>
      <small>{t("Shipping and taxes included", "Envío e impuestos incluidos")}</small>
    </div>
  );
  const terms = t(
    "Pay upfront. A licensed provider decides whether treatment is right for you. An order does not guarantee a prescription. If treatment is not approved, you receive a full refund. Have a photo ID ready.",
    "El pago es por adelantado. Un profesional autorizado decide si el tratamiento es adecuado para ti. La compra no garantiza una receta. Si no se aprueba el tratamiento, recibirás un reembolso completo. Ten lista una identificación con foto.",
  );
  return (
    <main
      data-storefront=""
      className={styles.shop}
      lang={lang}
      style={
        {
          "--brand-action": s.primary ?? undefined,
          "--brand-surface": s.surface ?? undefined,
          "--accent-store": s.accent || "#214f40",
        } as CSSProperties
      }
    >
      <header>
        <div className={styles.wrap}>
          <a href="#home" aria-label={s.brand} className={styles.brand}>
            {s.logo ? (
              <img
                alt={s.brand}
                src={s.logo}
                style={{ height: 42, width: "auto", maxWidth: "min(39vw,170px)", objectFit: "contain" }}
              />
            ) : (
              <>
                <Leaf size={24} />
                {s.brand}
              </>
            )}
          </a>
          <nav>
            <a href="#collection">{t("Shop", "Tienda")}</a>
            <a href="#care">{t("How it works", "Cómo funciona")}</a>
          </nav>
          {s.languages.length > 1 && (
            <button
              onClick={() => setLang(es ? "en" : "es")}
              aria-label={t("Switch to Spanish", "Cambiar a inglés")}
            >
              <Globe2 size={17} />
              {es ? "EN" : "ES"}
            </button>
          )}
          {accounts && (
            <a href={accountUrl} aria-label={myOrders} className={styles.accountLink}>
              <UserRound size={20} />
              <span>{myOrders}</span>
            </a>
          )}
          <button className={styles.bag} onClick={() => open()} aria-label={label + " (" + count + ")"}>
            <ShoppingBag size={20} />
            {count}
          </button>
        </div>
      </header>
      <div className={styles.wrap} id="home">
        {result === "pending" && <RefreshStatus pending />}
        {visitOrder ? (
          <PaidVisit href={accountUrl + "&order=" + visitOrder} signedIn={!!profile} lang={lang} />
        ) : (
          result && (
            <p className={styles.notice} role="status">
              {result === "paid"
                ? t(
                    "Payment confirmed. Your order is awaiting clinical review.",
                    "Pago confirmado. Tu orden está pendiente de revisión clínica.",
                  )
                : result === "cancelled"
                  ? t(
                      "Checkout cancelled. Your bag is saved in this tab.",
                      "Pago cancelado. Guardamos tu carrito en esta pestaña.",
                    )
                  : t(
                      "Checking payment. Refresh this page in a moment before trying again.",
                      "Estamos verificando el pago. Actualiza en un momento antes de volver a intentar.",
                    )}
              {accounts && result === "paid" && (
                <>
                  {" "}
                  <a href={accountUrl} className="underline">
                    {myOrders}
                  </a>
                </>
              )}
            </p>
          )
        )}
        <section className={styles.hero}>
          <div>
            <p className={styles.kicker}>
              {s.name
                ? t("Referred by ", "Te refiere ") + s.name
                : t("Online wellness store", "Tienda de bienestar")}
            </p>
            <h1>
              {t("Your wellness,", "Tu bienestar,")}
              <br />
              <em>{t("your way.", "a tu manera.")}</em>
            </h1>
            <p>
              {t(
                "Explore care options from home. Your order includes a free telehealth consultation.",
                "Explora opciones desde casa. Tu orden incluye una consulta virtual gratuita.",
              )}
            </p>
            <a className={styles.primary} href="#collection">
              {t("Shop the collection", "Ver productos")} <ArrowRight size={18} />
            </a>
          </div>
          <img src="/rx/wellness/hero-v1.webp" alt="" fetchPriority="high" />
        </section>
        <aside>
          <span>
            <Video />
            {t("Free consultation", "Consulta gratuita")}
          </span>
          <span>
            <ShieldCheck />
            {t("Clinical review", "Revisión clínica")}
          </span>
          <span>
            <Truck />
            {t("Shipping included", "Envío incluido")}
          </span>
        </aside>
        <section id="collection" className={styles.collection}>
          <div className={styles.bar}>
            <h2>{t("The collection", "La colección")}</h2>
            {s.items.length > 4 && (
              <label>
                <Search size={18} />
                <input
                  type="search"
                  placeholder={t("Find a product", "Buscar producto")}
                  aria-label={t("Search products", "Buscar productos")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            )}
          </div>
          {categories.length > 1 && (
            <div className={styles.filters}>
              {["", ...categories].map((c) => (
                <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>
                  {c || t("All products", "Todos")}
                </button>
              ))}
            </div>
          )}
          <div className={styles.grid}>
            {filtered.map((p) => (
              <article key={p.id}>
                <button className={styles.detail} onClick={() => open(p)}>
                  <div className={styles.image}>
                    <img alt="" src={photo(p)} loading="lazy" referrerPolicy="no-referrer" />
                  </div>
                  <small>{p.category}</small>
                  <h3>{p.title}</h3>
                </button>
                <div className={styles.price}>
                  <b>{usd(p.price)}</b>
                  <button
                    aria-label={add + " · " + p.title}
                    onClick={() => {
                      change(p, 1);
                      open();
                    }}
                  >
                    <Plus size={18} />
                    {t("Add", "Añadir")}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!filtered.length && (
            <p role="status">
              {t(
                "No products available for this selection.",
                "No hay productos disponibles para esta selección.",
              )}
            </p>
          )}
        </section>
        <section id="care" className={styles.care}>
          <h2>{t("How it works", "Cómo funciona")}</h2>
          <p>{terms}</p>
          <div>
            {[
              t("Place your order", "Haz tu pedido"),
              t("Complete your free consultation", "Completa tu consulta gratuita"),
              t("We ship approved orders", "Enviamos los pedidos aprobados"),
            ].map((step, i) => {
              const Icon = [ShoppingBag, Video, Truck][i];
              return (
                <div key={step}>
                  <Icon />
                  <h3>{step}</h3>
                </div>
              );
            })}
          </div>
        </section>
        <footer>
          <strong>{s.brand}</strong>
          <span>{s.support}</span>
          <a href="/privacy-policy">{t("Privacy", "Privacidad")}</a>
          <a href="/terms-of-service">{t("Terms", "Términos")}</a>
        </footer>
      </div>
      <dialog
        aria-labelledby="panel-title"
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className={styles.panel}>
          <div className={styles.bar}>
            <h2 id="panel-title">
              {screen === "details"
                ? t("Product details", "Detalles")
                : screen === "contact"
                  ? t("Delivery", "Envío")
                  : label}
            </h2>
            <button aria-label={close} disabled={busy} onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          {screen === "details" && product && (
            <>
              <div className={styles.image}>
                <img alt="" src={photo(product)} referrerPolicy="no-referrer" />
              </div>
              <h3>{product.title}</h3>
              <p>{product.description}</p>
              <p>{terms}</p>
              <button
                className={styles.primary}
                onClick={() => {
                  change(product, 1);
                  open();
                }}
              >
                {add} · {usd(product.price)} <Plus size={18} />
              </button>
            </>
          )}
          {screen === "bag" &&
            (rows.length ? (
              <>
                {accounts && !profile && (
                  <a className={styles.loginLink} href={accountUrl + "&bag=1"}>
                    {t("Returning customer? Sign in", "¿Ya has comprado? Inicia sesión")}{" "}
                    <ArrowRight size={16} />
                  </a>
                )}
                <fieldset disabled={busy}>
                  {rows.map((p) => (
                    <div className={styles.row} key={p.id}>
                      <img alt="" src={photo(p)} referrerPolicy="no-referrer" />
                      <div>
                        <b>{p.title}</b>
                        <div className={styles.qty}>
                          <button
                            aria-label={t("Remove one", "Quitar uno") + " " + p.title}
                            onClick={() => change(p, -1)}
                          >
                            <Minus size={15} />
                          </button>
                          {items[p.id]}
                          <button
                            disabled={items[p.id] >= 99}
                            aria-label={t("Add one", "Añadir uno") + " " + p.title}
                            onClick={() => change(p, 1)}
                          >
                            <Plus size={15} />
                          </button>
                        </div>
                      </div>
                      <strong>{usd(p.price * items[p.id])}</strong>
                    </div>
                  ))}
                  <label>
                    {t("Ship to", "Enviar a")}
                    <select
                      value={state}
                      onChange={(e) => {
                        setState(e.target.value);
                        save(items);
                      }}
                    >
                      <option value="">{t("Select a state", "Selecciona un estado")}</option>
                      {US_STATE_OPTIONS.filter((o) => s.states.includes(o.value)).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Discount code (optional)", "Código de descuento (opcional)")}
                    <input
                      value={coupon}
                      onChange={(e) => {
                        setCoupon(e.target.value);
                        save(items);
                      }}
                      maxLength={80}
                    />
                  </label>
                  {total}
                  <p>{terms}</p>
                  <button disabled={!state || busy} className={styles.primary} onClick={review}>
                    {busy ? t("Checking…", "Verificando…") : t("Review & checkout", "Revisar y pagar")}{" "}
                    <ArrowRight size={18} />
                  </button>
                </fieldset>
              </>
            ) : (
              <button className={styles.primary} onClick={() => dialog.current?.close()}>
                {t("Continue shopping", "Seguir comprando")}
              </button>
            ))}
          {screen === "contact" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void pay(new FormData(e.currentTarget));
              }}
            >
              <button type="button" onClick={() => setScreen("bag")} disabled={busy}>
                <ArrowLeft size={18} />
                {label}
              </button>
              {total}
              {quote?.ready ? (
                <p>
                  {t(
                    "Stripe test mode. Use fictional details only.",
                    "Modo de prueba de Stripe. Solo datos ficticios.",
                  )}
                </p>
              ) : (
                <p role="status" className={styles.notice}>
                  {t(
                    "Checkout is currently unavailable. No payment was taken.",
                    "El pago no está disponible en este momento. No se realizó ningún cargo.",
                  )}
                </p>
              )}
              {accounts && !profile && (
                <a className={styles.loginLink} href={accountUrl + "&bag=1"}>
                  {t("Returning customer? Sign in", "¿Ya has comprado? Inicia sesión")}{" "}
                  <ArrowRight size={16} />
                </a>
              )}
              <fieldset disabled={busy || !quote?.ready}>
                {[
                  ["firstName", t("First name", "Nombre"), "given-name"],
                  ["lastName", t("Last name", "Apellido"), "family-name"],
                  ["email", t("Email", "Correo electrónico"), "email"],
                  ["line1", t("Street address", "Dirección"), "address-line1"],
                  ["line2", t("Apt. (optional)", "Apto. (opcional)"), "address-line2"],
                  ["city", t("City", "Ciudad"), "address-level2"],
                  ["postalCode", t("ZIP code", "Código postal"), "postal-code"],
                ].map(([name, text, auto]) => (
                  <label key={name}>
                    {text}
                    <input
                      type={name === "email" ? "email" : "text"}
                      name={name}
                      defaultValue={
                        profile && (name === "firstName" || name === "lastName" || name === "email")
                          ? profile[name]
                          : undefined
                      }
                      readOnly={!!profile && name === "email"}
                      autoComplete={auto}
                      required={name !== "line2"}
                      maxLength={name === "email" ? 254 : 120}
                    />
                  </label>
                ))}
                <b>
                  {t("State", "Estado")} · {state}
                </b>
                <p>{terms}</p>
                <label>
                  <input type="checkbox" required name="accepted" />{" "}
                  {t("I am 18 or older and accept the ", "Tengo 18 años o más y acepto los ")}
                  <a href="/terms-of-service" target="_blank">
                    {t("terms", "términos")}
                  </a>{" "}
                  {t("and", "y la")}{" "}
                  <a href="/privacy-policy" target="_blank">
                    {t("privacy policy", "política de privacidad")}
                  </a>
                  .
                </label>
                <button disabled={busy} className={styles.primary}>
                  {t("Continue to Stripe", "Continuar a Stripe")} <ArrowRight size={18} />
                </button>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert">
              {messages[error] ||
                t(
                  "Unable to proceed. Please contact support before trying again.",
                  "No se pudo continuar. Contacta a soporte antes de volver a intentarlo.",
                )}
            </p>
          )}
        </div>
      </dialog>
    </main>
  );
}

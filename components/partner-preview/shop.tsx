"use client";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ArrowRight, ArrowLeft, ShoppingBag, Plus, Minus, X, Globe2 } from "lucide-react";
import type { Store } from "@/lib/partners/store";
import { formatCurrency as usd } from "@/lib/products/catalog";
import { US_STATE_OPTIONS } from "@/lib/locations/us-states";
import { reviewCart } from "./review";
import { StoreNavigation } from "@/app/rx/store-navigation";
import { StoreHome } from "@/app/rx/store-home";
import { StoreFooter } from "@/app/rx/store-footer";
import { StoreCatalog } from "@/app/rx/store-catalog";
import { isWeightLossCategory } from "@/lib/products/rx-weight-loss";
import { previewCatalog } from "./catalog";
import { storeTheme } from "./theme";
import "@/app/rx/rx-store.css";
import styles from "./shop.module.css";

type Item = Store["items"][number];
type Quote = { subtotalCents: number; discountCents: number; totalCents: number };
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
  internal = false,
  children,
}: {
  store: Store;
  internal?: boolean;
  children?: React.ReactNode;
}) {
  const [step, setStep] = useState(0);
  const [lang, setLang] = useState(s.language);
  const es = lang === "es";
  const t = (en: string, sp: string) => (es ? sp : en);
  const [query, setQuery] = useState<string | null>(null);
  const [info, setInfo] = useState("");
  const infoDialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Record<string, number>>({});
  const [product, setProduct] = useState<Item | null>(null);
  const [screen, setScreen] = useState<"bag" | "contact" | "details">("bag");
  const [state, setState] = useState("");
  const [coupon, setCoupon] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const rows = s.items.filter((p) => items[p.id] > 0);
  const count = rows.reduce((n, p) => n + items[p.id], 0);
  const subtotal = rows.reduce((n, p) => n + p.price * items[p.id], 0);
  const { categories, featured, catalog } = useMemo(
    () => previewCatalog(s.items, query ?? ""),
    [s.items, query],
  );
  const cartKey = (internal ? "gvh-preview-" : "gvh-bag-") + s.code;
  function save(bag: Record<string, number>) {
    setItems(bag);
    setStep(0);
    setQuote(null);
    setError("");

    try {
      sessionStorage.setItem(cartKey, JSON.stringify(bag));
    } catch {}
  }
  useEffect(() => {
    try {
      const old = JSON.parse(sessionStorage.getItem(cartKey) ?? "{}");
      const valid: Record<string, number> = {};
      for (const p of s.items)
        if (Number.isInteger(old[p.id]) && old[p.id] > 0 && old[p.id] <= 99) valid[p.id] = old[p.id];
      setItems(valid);
    } catch {}
  }, [cartKey, s.items]);
  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [screen]);
  function open(item?: Item) {
    if (busy) return;
    setStep(0);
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
    setStep(0);
    setQuote(null);
    try {
      if (internal && !s.revision) {
        setQuote({ subtotalCents: subtotal, discountCents: 0, totalCents: subtotal });
        setScreen("contact");
        return;
      }
      const res = await reviewCart(data());
      if ("error" in res) setError(res.error ?? "unavailable");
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
    "Pay upfront. A licensed provider decides whether treatment is right for you. An order does not guarantee a prescription. Have a photo ID ready.",
    "El pago es por adelantado. Un profesional autorizado decide si el tratamiento es adecuado para ti. La compra no garantiza una receta. Ten lista una identificación con foto.",
  );

  // Fragment-only routes keep preview clicks, reloads and browser history on this store.
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash.split("#")[1] || "";
      const [path, filters = ""] = hash.split("?");
      setQuery(path === "/catalog" ? filters : null);
      if (!path || path.startsWith("/")) window.scrollTo(0, 0);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function navigate(e: MouseEvent<HTMLDivElement>) {
    const href = (e.target as Element).closest("a")?.getAttribute("href");
    if (!href?.startsWith("#/") && href !== "#") return;
    e.preventDefault();
    const path = href.slice(1).split(/[?#]/)[0];
    if (path === "/cart") return open();
    if (path.startsWith("/products/")) {
      const item = s.items.find((p) => path === "/products/" + encodeURIComponent(p.id));
      if (item) open(item);
      return;
    }
    if (path === "/weight-loss") {
      const weight = categories.find((c) => isWeightLossCategory(c.name));
      window.location.hash = "#/catalog?category=" + encodeURIComponent(weight?.id ?? "");
      return;
    }
    if (path === "/catalog" || !path) {
      window.location.hash = href;
      window.scrollTo(0, 0);
      return;
    }
    setInfo(
      path === "/telehealth"
        ? t("Telehealth", "Telesalud")
        : path === "/affiliates"
          ? t("The affiliate program", "Programa de afiliados")
          : t("Customer account", "Mi cuenta"),
    );
    infoDialog.current?.showModal();
  }

  const theme = storeTheme(s.primary, s.surface, s.accent);
  const language = s.languages.length > 1 && (
    <button
      className={styles.language}
      onClick={() => setLang(es ? "en" : "es")}
      aria-label={t("Switch to Spanish", "Cambiar a inglés")}
    >
      <Globe2 size={16} />
      {es ? "EN" : "ES"}
    </button>
  );
  return (
    <div
      data-storefront=""
      lang={lang}
      className="rx-store min-h-screen bg-white text-clinic-ink"
      style={theme}
      onClickCapture={navigate}
      data-themed={theme ? "true" : undefined}
    >
      {(children || language) && (
        <div className={styles.toolbar}>
          {children}
          {internal && (
            <strong>
              {t(
                "Internal preview · No charges, orders or real consultations",
                "Vista previa · Sin cobros, pedidos ni consultas reales",
              )}
            </strong>
          )}
          {language}
        </div>
      )}
      <StoreNavigation
        base="#"
        categories={categories}
        cartCount={count}
        brand={s.brand}
        logo={s.logo}
        es={es}
        catalogActive={query !== null}
      />
      {!internal && (
        <p className={styles.notice}>
          {t(
            "Explore the catalog. Online orders are not open yet.",
            "Explora el catálogo. Los pedidos aún no están disponibles.",
          )}
        </p>
      )}
      {s.name && (
        <p className={styles.notice}>
          {t("Referred by ", "Te refiere ")}
          {s.name}
        </p>
      )}
      <main id="rx-main">
        {query === null ? (
          <StoreHome base="#" categories={categories} featured={featured} brand={s.brand} es={es} />
        ) : (
          <StoreCatalog
            base="#"
            {...catalog}
            es={es}
            brand={s.brand}
            onSearch={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const filters = new URLSearchParams({
                q: String(data.get("q") ?? ""),
                category: String(data.get("category") ?? ""),
              });
              window.location.hash = "#/catalog?" + filters;
            }}
            renderCart={(product) => (
              <div className="rx-add-cart">
                <button
                  type="button"
                  className="rx-home-primary"
                  aria-label={add + " · " + product.title}
                  onClick={() => {
                    const item = s.items.find((p) => p.id === product.id);
                    if (item) {
                      change(item, 1);
                      open();
                    }
                  }}
                >
                  <ShoppingBag size={17} aria-hidden="true" />
                  {t("Add to cart", "Añadir al carrito")}
                </button>
              </div>
            )}
          />
        )}
      </main>
      <StoreFooter base="#" brand={s.brand} support={s.code === "overview" ? undefined : s.support} es={es} />
      <div className={styles.shop}>
        <dialog ref={infoDialog} aria-labelledby="preview-info">
          <div className={styles.panel}>
            <div className={styles.bar}>
              <h2 id="preview-info">{info}</h2>
              <button aria-label={close} onClick={() => infoDialog.current?.close()}>
                <X />
              </button>
            </div>
            <p>
              {t(
                "This feature is unavailable in preview. You can browse products and review your bag here.",
                "Esta función no está disponible en la vista previa. Puedes explorar productos y revisar tu carrito.",
              )}
            </p>
            <button
              className={styles.primary}
              onClick={() => {
                infoDialog.current?.close();
                window.location.hash = "#/catalog";
              }}
            >
              {t("Explore the catalog", "Explora el catálogo")} <ArrowRight size={18} />
            </button>
          </div>
        </dialog>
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
                    ? t("Summary", "Resumen")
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
                    {!!s.revision && (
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
                    )}
                    {total}
                    <p>{terms}</p>
                    <button disabled={!state || busy} className={styles.primary} onClick={review}>
                      {busy ? t("Checking…", "Verificando…") : t("Review total", "Revisar total")}{" "}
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
              <div aria-live="polite">
                {total}
                {internal ? (
                  <>
                    <p className={styles.notice}>
                      {t(
                        "Simulation only. No payment, visit or shipment.",
                        "Simulación sin cobro, consulta ni envío real.",
                      )}
                    </p>
                    <h3>
                      {
                        [
                          t("Order review", "Revisión del pedido"),
                          t("Payment received", "Pago recibido"),
                          t("Clinical review pending", "En revisión clínica"),
                          t("Approved for fulfillment", "Aprobado para envío"),
                          t("Shipped · tracking available", "Enviado · seguimiento disponible"),
                          t("Not approved · refund pending", "No aprobado · reembolso pendiente"),
                        ][step]
                      }
                    </h3>
                    {step < 4 && (
                      <button className={styles.primary} onClick={() => setStep(step + 1)}>
                        {
                          [
                            t("Simulate payment", "Simular pago"),
                            t("Simulate free consultation", "Simular consulta gratuita"),
                            t("Simulate approval", "Simular aprobación"),
                            t("Simulate shipment", "Simular envío"),
                          ][step]
                        }{" "}
                        <ArrowRight size={18} />
                      </button>
                    )}
                    {step === 2 && (
                      <button onClick={() => setStep(5)}>
                        {t("Simulate non-approval", "Simular rechazo")}
                      </button>
                    )}
                  </>
                ) : (
                  <p className={styles.notice}>
                    {t(
                      "Ordering is not open yet. Your bag is saved in this tab.",
                      "Los pedidos aún no están disponibles. Guardamos tu carrito en esta pestaña.",
                    )}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStep(0);
                    setScreen("bag");
                  }}
                >
                  <ArrowLeft size={18} /> {label}
                </button>
              </div>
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
      </div>
    </div>
  );
}

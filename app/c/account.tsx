import type { CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Leaf,
  LogOut,
  Package,
  ShoppingBag,
  Truck,
  Video,
  ReceiptText,
  CircleHelp,
} from "lucide-react";
import type { StoreAccount } from "@/lib/partners/store-account";
import type { Store } from "@/lib/partners/store";
import { formatCurrency as usd } from "@/lib/products/catalog";
import { carrierLabel, carrierTrackingUrl } from "@/lib/orders/tracking";
import { accountLogout } from "./account-actions";
import { Visit, RefreshStatus } from "./consultation";
import { Login } from "./account-login";
import { storePath } from "./store-path";
import css from "./account.module.css";

type Row = StoreAccount["orders"][number];
type Translate = (en: string, es: string) => string;
function progress(row: Row, t: Translate) {
  if (row.paymentStatus === "REFUNDED" || row.orderStatus === "REFUNDED") return t("Refunded", "Reembolsado");
  if (row.orderStatus === "CANCELLED") return t("Cancelled", "Cancelado");
  if (row.paymentStatus === "FAILED") return t("Payment failed", "Pago fallido");
  if (row.paymentStatus !== "CAPTURED") return t("Awaiting payment", "Pago pendiente");
  if (row.shippedAt || row.orderPipelineStage === "SHIPPED") return t("Shipped", "Enviado");
  if (row.visit === "READY") return t("Your visit is ready", "Tu consulta está lista");
  if (row.visit === "MISSED") return t("Visit missed", "Consulta pendiente");
  if (row.visit === "REVIEW") return t("Checking invitation", "Verificando invitación");
  if (row.visit === "REFUND_REQUIRED") return t("Refund pending", "Reembolso pendiente");
  if (row.visit === "APPROVED" && row.orderPipelineStage === "APPROVAL")
    return t("Review complete", "Revisión completada");
  if (row.orderPipelineStage === "DEFERRED") return t("On hold", "En pausa");
  if (row.orderStatus === "COMPLETED") return t("Completed", "Completado");
  if (["APPROVAL", "PRESCRIPTION_CONFIRMED", "FULFILLMENT"].includes(row.orderPipelineStage))
    return t("Preparing shipment", "Preparando envío");
  if (["GFE", "MEDICAL_REVIEW"].includes(row.orderPipelineStage))
    return t("In clinical review", "En revisión clínica");
  return t("Payment received", "Pago recibido");
}
function Icon({ row }: { row: Row }) {
  const Symbol =
    row.paymentStatus !== "CAPTURED" || ["CANCELLED", "REFUNDED"].includes(row.orderStatus)
      ? ReceiptText
      : row.shippedAt || row.orderPipelineStage === "SHIPPED"
        ? Truck
        : ["GFE", "MEDICAL_REVIEW"].includes(row.orderPipelineStage)
          ? Video
          : Package;
  return (
    <span className={css.icon}>
      <Symbol size={22} strokeWidth={1.55} />
    </span>
  );
}
const number = (row: Row) => "#" + row.id.slice(0, 8).toUpperCase();
export function Account({
  store: s,
  account,
  page,
  orderId,
  bag,
}: {
  bag: boolean;
  store: Store;
  account: StoreAccount | null;
  page: number;
  orderId?: string;
}) {
  const lang = s.language,
    es = lang === "es";
  const t: Translate = (en, sp) => (es ? sp : en);
  const date = (value: Date) =>
    value.toLocaleDateString(es ? "es-US" : "en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const home = storePath(s.code, lang, s.custom);
  const list = home + "&account=1";
  const back = list + "&page=" + page;
  const detail = account?.detail;
  const tracking = detail?.shippingTrackingCode?.trim() || null;
  const carrier = detail?.shippingCarrier || null;
  const trackingUrl = carrierTrackingUrl(carrier, tracking);
  const shop = (
    <a className={css.action} href={home + "#collection"}>
      {t("Shop the collection", "Ver productos")}
      <ArrowRight size={17} />
    </a>
  );
  const help = s.support && (
    <p className={css.help}>
      <CircleHelp size={17} />
      {/^[^\s@?]+@[^\s@?]+\.[a-zA-Z]+$/.test(s.support) ? (
        <a href={"mailto:" + s.support}>{s.support}</a>
      ) : (
        s.support
      )}
    </p>
  );
  return (
    <main
      data-storefront=""
      lang={lang}
      data-clarity-mask="true"
      className={css.account}
      style={
        {
          "--brand-action": s.primary ?? undefined,
          "--brand-surface": s.surface ?? undefined,
          "--accent": s.accent || "#164f44",
        } as CSSProperties
      }
    >
      <header>
        <div>
          <a href={home} className={css.brand}>
            {s.logo ? (
              <img
                alt={s.brand}
                src={s.logo}
                style={{ height: 42, width: "auto", maxWidth: "min(39vw,170px)", objectFit: "contain" }}
              />
            ) : (
              <>
                <Leaf size={23} />
                {s.brand}
              </>
            )}
          </a>
          {s.languages.length > 1 && (
            <a
              href={
                storePath(s.code, es ? "en" : "es", s.custom) +
                "&account=1&page=" +
                page +
                (bag ? "&bag=1" : "") +
                (orderId ? "&order=" + encodeURIComponent(orderId) : "")
              }
              aria-label={t("Switch to Spanish", "Cambiar a inglés")}
            >
              {es ? "EN" : "ES"}
            </a>
          )}
          {account && (
            <form action={accountLogout.bind(null, s.code, lang)}>
              <button aria-label={t("Sign out", "Cerrar sesión")}>
                <LogOut size={18} />
                <span>{t("Sign out", "Cerrar sesión")}</span>
              </button>
            </form>
          )}
        </div>
      </header>
      <section>
        <a className={css.back} href={account && orderId ? back : home}>
          <ArrowLeft size={17} />
          {account && orderId ? t("All orders", "Mis pedidos") : t("Back to store", "Volver a la tienda")}
        </a>
        {!account ? (
          <div className={css.login}>
            <div>
              <Login orderId={orderId} bag={bag} code={s.code} lang={lang} />
              {help}
            </div>
            <img alt="" src="/rx/wellness/telehealth-home-v1.webp" />
          </div>
        ) : orderId ? (
          detail ? (
            <>
              <div className={css.heading}>
                <h1>
                  {t("Order ", "Pedido ")}
                  {number(detail)}
                </h1>
                <p>{date(detail.createdAt)}</p>
              </div>
              <div className={css.columns}>
                <div>
                  <article className={css.ship}>
                    <div className={css.line}>
                      <Icon row={detail} />
                      <h2>{progress(detail, t)}</h2>
                    </div>
                    {detail.shippedAt && (
                      <p>
                        {t("Shipped on ", "Enviado el ")}
                        {date(detail.shippedAt)}
                      </p>
                    )}
                    {detail.visit && !tracking ? (
                      <Visit code={s.code} lang={lang} id={detail.id} state={detail.visit} />
                    ) : tracking ? (
                      <>
                        <div className={css.tracking}>
                          <small>
                            {carrier ? carrierLabel(carrier) : t("Tracking number", "Número de rastreo")}
                          </small>
                          <strong>{tracking}</strong>
                        </div>
                        {trackingUrl && (
                          <a
                            className={css.action}
                            href={trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                          >
                            {t("Track shipment", "Rastrear envío")}
                            <ArrowUpRight size={18} />
                          </a>
                        )}
                      </>
                    ) : (
                      !["CANCELLED", "REFUNDED"].includes(detail.orderStatus) &&
                      detail.paymentStatus === "CAPTURED" &&
                      detail.orderPipelineStage !== "DEFERRED" && (
                        <p>
                          {t(
                            "Tracking will appear here when added to your order.",
                            "El rastreo aparecerá aquí cuando se registre en tu pedido.",
                          )}
                        </p>
                      )
                    )}
                  </article>
                  {help}
                </div>
                <article className={css.receipt}>
                  <h2>{t("Order summary", "Resumen del pedido")}</h2>
                  <ul>
                    {detail.items.map((item, i) => (
                      <li key={i}>
                        <div>
                          {item.product.title}
                          <small>
                            {t("Quantity", "Cantidad")} · {item.quantity}
                          </small>
                        </div>
                        {usd(item.totalCents)}
                      </li>
                    ))}
                  </ul>
                  <dl>
                    {[
                      [t("Subtotal", "Subtotal"), usd(detail.subtotalCents)],
                      [
                        t("Discount", "Descuento"),
                        detail.discountCents ? "−" + usd(detail.discountCents) : "",
                      ],
                      [
                        t("Shipping", "Envío"),
                        detail.shippingCents ? usd(detail.shippingCents) : t("Included", "Incluido"),
                      ],
                      [
                        t("Tax", "Impuestos"),
                        detail.taxCents ? usd(detail.taxCents) : t("Included", "Incluidos"),
                      ],
                      ["Total", usd(detail.totalCents)],
                    ].map(
                      ([label, value]) =>
                        value && (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ),
                    )}
                  </dl>
                </article>
              </div>
              <div className={css.bottom}>{shop}</div>
            </>
          ) : (
            <div className={css.empty}>
              <h1>{t("Order unavailable", "Pedido no disponible")}</h1>
              <a href={list}>{t("View my orders", "Ver mis pedidos")}</a>
            </div>
          )
        ) : (
          <>
            <div className={css.heading}>
              <h1>{t("My orders", "Mis pedidos")}</h1>
              {account.firstName && (
                <p>
                  {t("Hi, ", "Hola, ")}
                  {account.firstName}.
                </p>
              )}
            </div>
            {account.orders.some((row) => row.visit && row.visit !== "REFUND_REQUIRED") && <RefreshStatus />}
            {account.orders.length ? (
              <>
                <div className={css.orders}>
                  {account.orders.map((row) => (
                    <a key={row.id} href={back + "&order=" + row.id}>
                      <Icon row={row} />
                      <div>
                        <small>
                          {date(row.createdAt)} · {number(row)}
                        </small>
                        <h2>{progress(row, t)}</h2>
                        <p>
                          {row.items[0]?.product.title}
                          {row.items.length > 1 ? " +" + (row.items.length - 1) : ""}
                        </p>
                      </div>
                      <b>{usd(row.totalCents)}</b>
                      <ChevronRight size={18} />
                    </a>
                  ))}
                </div>
                {(page > 1 || account.hasNext) && (
                  <nav aria-label={t("Order pages", "Páginas de pedidos")}>
                    {page > 1 && (
                      <a href={list + "&page=" + (page - 1)}>
                        <ArrowLeft size={16} />
                        {t("Newer", "Más recientes")}
                      </a>
                    )}
                    {account.hasNext && (
                      <a href={list + "&page=" + (page + 1)}>
                        {t("Older", "Anteriores")}
                        <ArrowRight size={16} />
                      </a>
                    )}
                  </nav>
                )}
              </>
            ) : (
              <div className={css.empty}>
                <ShoppingBag size={29} />
                <h2>
                  {page > 1
                    ? t("No more orders", "No hay más pedidos")
                    : t("No orders yet", "Aún no tienes pedidos")}
                </h2>
                {page > 1 ? (
                  <a href={list}>{t("All orders", "Ver pedidos")}</a>
                ) : (
                  <p>
                    {t(
                      "Your purchases from this store will appear here.",
                      "Tus compras de esta tienda aparecerán aquí.",
                    )}
                  </p>
                )}
              </div>
            )}
            <div className={css.bottom}>
              {shop}
              {help}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

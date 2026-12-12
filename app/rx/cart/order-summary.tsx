import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatCurrency } from "@/lib/products/catalog";
import type { loadRxCartView } from "@/lib/orders/rx-cart-view";
import { removeCartCoupon } from "./actions";
import { CartSubmit } from "./cart-submit";

type CartView = Awaited<ReturnType<typeof loadRxCartView>>;
export function OrderSummary({
  view,
  base,
  checkout = false,
}: {
  view: CartView;
  base: string;
  checkout?: boolean;
}) {
  const { quote, cart } = view;
  const unitCount = quote?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  return (
    <aside className="rx-cart-summary" aria-label="Order summary">
      <h2>Order summary</h2>
      {checkout && (
        <ul className="rx-checkout-items">
          {view.lines.map((line) => (
            <li key={line.productId}>
              <span>
                {line.quantity} × {line.product?.title ?? "Unavailable product"}
              </span>
              <strong>{line.product && formatCurrency(line.product.priceCents * line.quantity)}</strong>
            </li>
          ))}
        </ul>
      )}
      {quote ? (
        <dl>
          <div>
            <dt>
              Products · {unitCount} {unitCount === 1 ? "unit" : "units"}
            </dt>
            <dd>{formatCurrency(quote.subtotalCents)}</dd>
          </div>
          <div>
            <dt>Shipping</dt>
            <dd>Included</dd>
          </div>
          <div>
            <dt>Tax</dt>
            <dd>Included</dd>
          </div>
          <div className="rx-cart-total">
            <dt>Total</dt>
            <dd>{formatCurrency(quote.totalCents)}</dd>
          </div>
        </dl>
      ) : (
        <p className="rx-cart-note">Pricing is unavailable until the items in your cart are reviewed.</p>
      )}
      {!!quote?.discountCents && (
        <p className="rx-cart-note">Discount −{formatCurrency(quote.discountCents)}</p>
      )}
      {!checkout && cart.couponCode && (
        <form action={removeCartCoupon}>
          <p className="rx-cart-note">
            Promo codes are unavailable for this checkout. Remove the code to see the current price.
          </p>
          <CartSubmit>Remove promo code</CartSubmit>
        </form>
      )}
      {!checkout &&
        !cart.couponCode &&
        (quote ? (
          <Link href={`${base}/checkout#checkout`} className="rx-home-primary">
            Continue to checkout <ArrowRight size={17} aria-hidden="true" />
          </Link>
        ) : (
          <button disabled className="rx-cart-payment-disabled">
            Review your cart to continue
          </button>
        ))}
      {!checkout && (
        <Link href={`${base}/catalog#catalog`} className="rx-cart-continue">
          Continue shopping
        </Link>
      )}
    </aside>
  );
}

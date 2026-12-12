import { receiptOrder } from "./receipt";
import { PaymentReturn } from "./payment-return";
import { resumePayment, editUnpaidOrder } from "./actions";
import { CartSubmit } from "../cart/cart-submit";
import { formatCurrency } from "@/lib/products/catalog";
import { getCompanyStripeRuntimeConfig } from "@/lib/payments/stripe-config";
import { assertRxStripeConfiguration } from "@/lib/payments/rx-stripe-policy";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, LockKeyhole, CircleCheck, Clock3 } from "lucide-react";
import { requireRxCompany, rxBasePath } from "@/lib/products/rx-catalog";
import { loadRxCartView } from "@/lib/orders/rx-cart-view";
import { OrderSummary } from "../cart/order-summary";
import { randomUUID } from "node:crypto";
import { rxCheckoutCanCharge } from "@/lib/payments/rx-checkout-release";
import { getCustomerSession } from "@/lib/customers/customer-session";
import { prisma } from "@/lib/db/prisma";
import { CheckoutShippingForm } from "./shipping-form";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; checkout?: string; retry?: string }>;
}) {
  const company = await requireRxCompany();
  const [base, params] = await Promise.all([rxBasePath(), searchParams]);
  if (params.order) {
    const order = await receiptOrder(company.id, params.order);
    const paid = order?.paymentStatus === "CAPTURED";
    const pending = order?.paymentStatus === "PENDING";
    const cancelled = pending && params.checkout === "cancelled";
    const Icon = paid ? CircleCheck : Clock3;
    return (
      <section className="rx-cart-page rx-receipt" data-clarity-mask="true">
        <Icon size={44} aria-hidden="true" />
        <h1>
          {!order
            ? "Check your order"
            : paid
              ? "Payment received"
              : order.paymentStatus === "REFUNDED"
                ? "Payment refunded"
                : cancelled
                  ? "Payment paused"
                  : pending
                    ? "Confirming payment"
                    : "Checkout closed"}
        </h1>
        {order && (
          <>
            <PaymentReturn id={order.id} paid={paid} poll={pending && !cancelled} />
            <p>
              Order #{order.id.slice(0, 8).toUpperCase()} · {formatCurrency(order.totalCents)}
            </p>
          </>
        )}
        <p role="status">
          {!order
            ? "Open this page in the browser you used to check out or contact us before trying to pay again."
            : paid
              ? "Thank you. Our team will follow up with next steps. Prescription orders require clinical approval before shipping."
              : cancelled
                ? "Your cart is saved. Pick up where you left off."
                : pending
                  ? "We’re waiting for confirmation from Stripe. Please don’t pay again."
                  : order.paymentStatus === "REFUNDED"
                    ? "This order has been refunded."
                    : "This payment session has ended. Your cart is still available."}
        </p>
        {cancelled && rxCheckoutCanCharge() && (
          <form action={resumePayment.bind(null, order.id)}>
            <CartSubmit pendingText="Opening Stripe…">Resume payment</CartSubmit>
          </form>
        )}
        {cancelled && (
          <form action={editUnpaidOrder.bind(null, order.id)}>
            <CartSubmit className="rx-cart-continue" pendingText="Closing checkout…">
              Cancel payment and edit cart
            </CartSubmit>
          </form>
        )}
        {params.retry && pending && (
          <p role="alert">
            We couldn't confirm your last request. Check the payment status or contact support before trying
            again.
          </p>
        )}
        {pending ? (
          <Link className="rx-cart-continue" href={base + "/checkout?order=" + order.id}>
            Check payment status
          </Link>
        ) : (
          <Link className="rx-cart-continue" href={base + (paid ? "/catalog" : "/cart")}>
            {paid ? "Continue shopping" : "View cart"}
          </Link>
        )}
        <a className="rx-cart-continue" href="mailto:support@govirtualhealth.com">
          Contact support
        </a>
      </section>
    );
  }
  const view = await loadRxCartView(company.id);
  if (!view.lines.length || !view.quote || view.cart.couponCode) redirect(base + "/cart#cart");
  let ready = rxCheckoutCanCharge();
  if (ready) {
    try {
      assertRxStripeConfiguration(await getCompanyStripeRuntimeConfig(company.id));
    } catch {
      ready = false;
    }
  }
  const customer = ready ? await getCustomerSession() : null;
  const address = customer
    ? await prisma.customerAddress.findFirst({
        where: { customerId: customer.id, customer: { companyId: company.id }, country: "US" },
        orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
        select: { line1: true, line2: true, city: true, state: true, postalCode: true },
      })
    : null;
  return (
    <section id="checkout" className="rx-cart-page rx-pay" data-clarity-mask="true">
      <Link href={base + "/cart#cart"} className="rx-cart-back">
        <ArrowLeft size={16} aria-hidden="true" />
        Edit cart
      </Link>
      <h1>Checkout</h1>
      <p className="rx-cart-intro">
        <LockKeyhole size={15} aria-hidden="true" /> Secure payment with Stripe · Shipping and tax included
      </p>
      <div className="rx-cart-grid">
        {ready ? (
          <CheckoutShippingForm
            requestId={randomUUID()}
            totalCents={view.quote.totalCents}
            address={address}
            email={customer?.email}
          />
        ) : (
          <section className="rx-checkout-step">
            <h2>Payment is temporarily unavailable</h2>
            <p>
              Your cart is saved in this browser. Please try again later or{" "}
              <a href="mailto:support@govirtualhealth.com">contact support</a>.
            </p>
          </section>
        )}
        <OrderSummary view={view} base={base} checkout />
      </div>
    </section>
  );
}

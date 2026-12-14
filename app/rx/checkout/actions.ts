"use server";

import { requireRxCompany, rxBasePath } from "@/lib/products/rx-catalog";
import { rxGuestSchema, limitRxAttempts } from "@/lib/orders/rx-guest";
import { receiptOrder, rememberReceipt } from "./receipt";
import { emptyRxCart } from "@/lib/orders/rx-cart";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { getCustomerSession } from "@/lib/customers/customer-session";
import { readRxCart, saveRxCart } from "@/lib/orders/rx-cart-session";
import { createRxCheckoutOrder } from "@/lib/orders/rx-checkout-order";
import { RX_REFERRAL_COOKIE } from "@/lib/referrals/rx-browsing-referral";
import Stripe from "stripe";
import { rxPaymentContractSchema } from "@/lib/payments/rx-stripe-policy";
import { closeExpiredRxOrder, createRxStripeCheckout } from "@/lib/payments/rx-stripe-checkout";
import { rxCheckoutCanCharge } from "@/lib/payments/rx-checkout-release";
import { assertRxStripeConfiguration } from "@/lib/payments/rx-stripe-policy";
import { getCompanyStripeRuntimeConfig } from "@/lib/payments/stripe-config";
import { readSmsChoice } from "@/lib/legal/sms-consent";

export type CheckoutState = { error?: string };
export async function startRxCheckout(_previous: CheckoutState, form: FormData): Promise<CheckoutState> {
  if (!rxCheckoutCanCharge())
    return { error: "Online payment is not available yet. No payment has been taken." };
  const { id: companyId } = await requireRxCompany();
  const customer = await getCustomerSession();
  let paymentUrl: string;
  try {
    // Fail before persisting an order if credentials are missing or in the wrong mode.
    const config = await getCompanyStripeRuntimeConfig(companyId);
    assertRxStripeConfiguration(config);
    const cart = await readRxCart(companyId);
    const buyer = customer?.userId
      ? { companyId, customerId: customer.id, userId: customer.userId }
      : {
          companyId,
          guest: rxGuestSchema.parse(
            Object.fromEntries(
              ["firstName", "lastName", "email", "phone", "birthSex", "dateOfBirth"].map((k) => [
                k,
                form.get(k),
              ]),
            ),
          ),
        };
    if (buyer.guest)
      await limitRxAttempts(
        prisma,
        companyId,
        buyer.guest.email,
        (await headers()).get("x-vercel-forwarded-for")?.split(",")[0] ?? null,
      );
    const referral = (await cookies()).get(RX_REFERRAL_COOKIE)?.value;
    const order = await createRxCheckoutOrder(
      prisma,
      buyer,
      {
        requestId: form.get("requestId"),
        expectedTotalCents: Number(form.get("expectedTotalCents")),
        ...readSmsChoice(form),
        cart: { items: cart.items, couponCode: cart.couponCode },
        shipping: {
          line1: form.get("line1"),
          line2: form.get("line2") ?? "",
          city: form.get("city"),
          state: form.get("state"),
          postalCode: form.get("postalCode"),
          country: "US",
        },
      },
      referral,
    );
    paymentUrl = (await createRxStripeCheckout(prisma, order)).url;
    await rememberReceipt(companyId, order.orderId, config.webhookSecret!);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const messages: Record<string, string> = {
      RX_TRY_LATER: "Please wait 15 minutes before trying again.",
      RX_GUEST_REVIEW:
        "Check your full name, phone, email and date of birth. If you need help, contact support.",
      RX_SESSION_EXPIRED: "Your previous session expired. Please try again to start a new payment.",
      SMS_PHONE_REQUIRED:
        "Please update the phone number in your profile, or leave text updates unchecked to continue without SMS.",
      INVALID_SMS_CONSENT: "Please refresh this page and review the optional text updates choice.",
      PRODUCT_UNAVAILABLE: "An item is no longer available. Return to your cart to remove it.",
      RX_PRICE_CHANGED: "The price has changed. Return to your cart to review the current total.",
      RX_CUSTOMER_DETAILS_REQUIRED:
        "Your customer profile needs to be completed before ordering. Please contact our team.",
      RX_PENDING_CHECKOUT_REVIEW_REQUIRED:
        "You already have a pending checkout. Please contact our team before changing that order.",
      RX_ADJUSTED_TOTAL_REVIEW_REQUIRED:
        "This selection needs a pricing review before payment. Please contact our team.",
      ORIGINAL_SELLER_REVIEW_REQUIRED:
        "We need to confirm your original seller before you can pay. Please contact our team.",
      HISTORICAL_OWNER_REVIEW_REQUIRED:
        "We need to verify your purchase history before you can pay. Please contact our team.",
    };
    return {
      error:
        error instanceof Error && error.name === "ZodError"
          ? "Check your personal and shipping details. You must be at least 18 to order."
          : Object.hasOwn(messages, code)
            ? messages[code]
            : "We could not open secure payment. No payment was taken by this request. Please try again or contact our team.",
    };
  }
  // Next's redirect throws; keep it outside the error handler. Never mark paid here.
  redirect(paymentUrl);
}

export async function clearPurchasedCart(id: string) {
  const { id: companyId } = await requireRxCompany();
  const order = await receiptOrder(companyId, id);
  if ((await cookies()).has("rx_cleared_" + id) || order?.paymentStatus !== "CAPTURED") return;
  const cart = await readRxCart(companyId);
  if (
    cart.items.length === order.items.length &&
    cart.items.every((i) =>
      order.items.some((line) => line.productId === i.productId && line.quantity === i.quantity),
    )
  ) {
    await saveRxCart(emptyRxCart(companyId), await rxBasePath());
  }
  (await cookies()).set("rx_cleared_" + id, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 86400,
  });
}
export async function resumePayment(id: string) {
  const { id: companyId } = await requireRxCompany();
  const order = await receiptOrder(companyId, id);
  const base = await rxBasePath();
  let url = base + "/checkout?order=" + encodeURIComponent(id) + "&retry=1";
  if (order?.paymentStatus === "PENDING" && rxCheckoutCanCharge()) {
    try {
      url = (
        await createRxStripeCheckout(prisma, { companyId, customerId: order.customerId, orderId: order.id })
      ).url;
    } catch {
      /* Reload persisted status instead of creating another order. */
    }
  }
  redirect(url);
}

export async function editUnpaidOrder(id: string) {
  const { id: companyId } = await requireRxCompany();
  const base = await rxBasePath();
  const order = await receiptOrder(companyId, id);
  let expired = false;
  if (order?.paymentStatus === "PENDING") {
    try {
      const { referralMetadata } = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        select: { referralMetadata: true },
      });
      const contract = rxPaymentContractSchema.parse(
        (referralMetadata as Record<string, unknown>)?.rxCheckout,
      );
      const config = await getCompanyStripeRuntimeConfig(companyId);
      assertRxStripeConfiguration(config);
      if (
        contract.sessionId &&
        contract.companyId === companyId &&
        contract.mode === config.mode &&
        contract.orderId === id &&
        contract.customerId === order.customerId
      ) {
        const sessions = new Stripe(config.secretKey!, { timeout: 10000 }).checkout.sessions;
        const session = await sessions.retrieve(contract.sessionId);
        if (session.client_reference_id === id && session.payment_status === "unpaid") {
          await closeExpiredRxOrder(
            prisma,
            session.status === "open" ? await sessions.expire(session.id) : session,
          );
          expired = true;
        }
      }
    } catch {
      /* Never allow an ambiguous attempt to be replaced. */
    }
  }
  redirect(expired ? base + "/cart#cart" : base + "/checkout?order=" + encodeURIComponent(id) + "&retry=1");
}

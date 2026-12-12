import { prepareVisit } from "@/lib/qualiphy/store-consultation";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/db/prisma";
import { StripeProvider } from "@/lib/payments/providers/stripe-provider";
import { reconcilePortalFee } from "@/lib/payments/agency-fee";
import { stripeRuntimeConfigForEvent } from "@/lib/payments/stripe-config";
import { acceptPortalRefund, recordPortalPayment } from "@/lib/payments/portal-stripe";
import { deliverPortalPayment } from "@/lib/webhooks/dispatch";
import { isRxStripeEvent, processRxStripeWebhook } from "@/lib/payments/rx-stripe-webhook";
import { rxWebhookCanProcess } from "@/lib/payments/rx-checkout-release";
import { reconcileRxAgencyFee } from "@/lib/payments/rx-agency-fee";
import { dispatchRxPaymentCaptured } from "@/lib/payments/rx-payment-effects";

async function saveStripePaymentMethod(paymentIntent: Stripe.PaymentIntent) {
  if (!paymentIntent.customer || !paymentIntent.payment_method || typeof paymentIntent.payment_method !== "string") return;
  const customerId = paymentIntent.metadata.customerId;
  const companyId = paymentIntent.metadata.companyId;
  const stripeConfig = stripeRuntimeConfigForEvent(paymentIntent.livemode, paymentIntent.metadata.stripeMode);
  if (!customerId || !companyId || !stripeConfig.secretKey) return;

  const stripe = new Stripe(stripeConfig.secretKey);
  const paymentMethod = await stripe.paymentMethods.retrieve(paymentIntent.payment_method);
  const card = paymentMethod.card;
  if (!card) return;

  await prisma.paymentMethod.upsert({
    where: {
      companyId_providerCode_providerPaymentMethodId: {
        companyId,
        providerCode: "stripe",
        providerPaymentMethodId: paymentMethod.id
      }
    },
    create: {
      companyId,
      customerId,
      providerCode: "stripe",
      providerCustomerId: typeof paymentIntent.customer === "string" ? paymentIntent.customer : paymentIntent.customer.id,
      providerPaymentMethodId: paymentMethod.id,
      type: paymentMethod.type,
      brand: card.brand,
      last4: card.last4,
      expMonth: card.exp_month,
      expYear: card.exp_year,
      isDefault: true
    },
    update: {
      providerCustomerId: typeof paymentIntent.customer === "string" ? paymentIntent.customer : paymentIntent.customer.id,
      brand: card.brand,
      last4: card.last4,
      expMonth: card.exp_month,
      expYear: card.exp_year,
      status: "ACTIVE"
    }
  });
}

export async function POST(request: Request) {
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature");
  const event = new StripeProvider().constructWebhookEvent(payload, signature);

  if (!event) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  // RX orders must never use the legacy path (which does not settle RX ownership).
  // Processing has its own switch: stopping new checkouts must not abandon paid orders.
  if (await isRxStripeEvent(prisma, event)) {
    if (!rxWebhookCanProcess()) return NextResponse.json({ error: "RX payment processing is awaiting release validation" }, { status: 503 });
    const config = stripeRuntimeConfigForEvent(event.livemode);
    try {
      const status = await processRxStripeWebhook(prisma, payload, signature!, config, event.type, {
        transferAgencyFee: input => reconcileRxAgencyFee(prisma, input.orderId, config),
        reverseAgencyFee: input => reconcileRxAgencyFee(prisma, input.orderId, config),
        paymentCaptured: input => dispatchRxPaymentCaptured(prisma, input)
      });
      return NextResponse.json({ received: true, status });
    } catch {
      // Persisted capture, fee intents and delivery IDs permit a safe Stripe retry.
      console.error("RX payment processing requires retry or reconciliation", { eventId: event.id, eventType: event.type });
      return NextResponse.json({ error: "RX payment processing requires retry or reconciliation" }, { status: 503 });
    }
  }

  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded" ||
        event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
      const work = await recordPortalPayment(event);
      if (work) {
        const effects = [deliverPortalPayment(work)];
        if (work.paid) {
          effects.push(reconcilePortalFee(work.orderId, event.livemode));
          if(work.store && !event.livemode)effects.push(prepareVisit(work.orderId));
          if (event.type === "payment_intent.succeeded" && !work.store) effects.push(saveStripePaymentMethod(event.data.object));
        }
        const results = await Promise.allSettled(effects);
        if (results.some(result => result.status === "rejected")) throw new Error("PAYMENT_EFFECT_RETRY");
      }
    } else if (event.type === "charge.refunded") {
      const orderId = await acceptPortalRefund(event);
      if (orderId) await reconcilePortalFee(orderId, event.livemode);
    }
  } catch {
    console.error("Portal Stripe event requires retry or review", { eventId: event.id, eventType: event.type });
    return NextResponse.json({ error: "Payment requires retry or review" }, { status: 503 });
  }

  return NextResponse.json({ received: true, provider: "stripe", event: event.type });
}

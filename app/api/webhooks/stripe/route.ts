import { closeExpiredRxOrder } from "@/lib/payments/rx-stripe-checkout";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/db/prisma";
import { companyAdminUserIds, moneyFromCents, notifyUsers, orderRecipientUserIds, personDisplayName } from "@/lib/notifications";
import { StripeProvider } from "@/lib/payments/providers/stripe-provider";
import { processAgencyFeeReversal, processAgencyFeeTransfer } from "@/lib/payments/agency-fee";
import { stripeRuntimeConfigForEvent } from "@/lib/payments/stripe-config";
import { phoneForWebhook } from "@/lib/phone";
import { orderReceiptUrl } from "@/lib/payments/short-links";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";
import { isRxStripeEvent, processRxStripeWebhook } from "@/lib/payments/rx-stripe-webhook";
import { rxWebhookCanProcess } from "@/lib/payments/rx-checkout-release";
import { reconcileRxAgencyFee } from "@/lib/payments/rx-agency-fee";
import { dispatchRxPaymentCaptured } from "@/lib/payments/rx-payment-effects";

function jsonSafe(value: unknown) {
  return JSON.parse(JSON.stringify(value));
}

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

async function markOrderCaptured({
  orderId,
  providerTransactionId,
  eventType,
  rawEvent,
  chargeId,
  livemode,
  metadataMode
}: {
  orderId: string;
  providerTransactionId: string | null;
  eventType: string;
  rawEvent: unknown;
  chargeId?: string | null;
  livemode?: boolean;
  metadataMode?: string | null;
}) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      consultantProfile: {
        include: {
          user: true,
          partnerProfile: true,
          managerProfile: true,
          groupLeaderProfile: { include: { managerProfile: true } }
        }
      },
      partnerProfile: { include: { user: true } },
      managerProfile: true,
      groupLeaderProfile: { include: { user: true, managerProfile: true } }
    }
  });

  if (!order) return;
  const wasCaptured = order.paymentStatus === "CAPTURED";

  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: "CAPTURED",
        orderStatus: "PROCESSING",
        orderPipelineStage: "NEW_SALE",
        orderPipelineUpdatedAt: new Date(),
        commissionStatus: "PENDING"
      }
    }),
    prisma.paymentTransaction.create({
      data: {
        companyId: order.companyId,
        orderId: order.id,
        providerCode: "stripe",
        providerTransactionId,
        amountCents: order.totalCents,
        status: "CAPTURED",
        eventType,
        rawEvent: jsonSafe(rawEvent)
      }
    }),
    ...(wasCaptured
      ? []
      : [
          prisma.customer.update({
            where: { id: order.customerId },
            data: {
              lifetimeValueCents: { increment: order.totalCents },
              lastPurchaseAt: new Date(),
              pipelineStage: "NEW_SALE",
              pipelineUpdatedAt: new Date()
            }
          })
        ])
  ]);

  if (!wasCaptured) {
    const adminIds = await companyAdminUserIds(prisma, order.companyId);
    const customerName = personDisplayName(order.customer);
    await notifyUsers(prisma, [
      ...orderRecipientUserIds(order).map((userId) => ({
        userId,
        title: "Payment received",
        body: `${customerName}'s order is paid and now pending clinical review.`,
        metadata: {
          type: "order_payment",
          orderId: order.id,
          customerId: order.customerId,
          stage: "NEW_SALE",
          amountCents: order.totalCents
        }
      })),
      ...adminIds.map((userId) => ({
        userId,
        title: "New sale ready for Exam",
        body: `${customerName} paid ${moneyFromCents(order.totalCents)}. Start the Exam workflow.`,
        metadata: {
          type: "order_payment",
          orderId: order.id,
          customerId: order.customerId,
          stage: "NEW_SALE",
          amountCents: order.totalCents
        }
      }))
    ]);
  }

  const payload = {
    provider: "stripe",
    providerTransactionId,
    orderId: order.id,
    customerId: order.customerId,
    customerEmail: order.customer.email,
    customerPhone: phoneForWebhook(order.customer.phone),
    customerName: [order.customer.firstName, order.customer.lastName].filter(Boolean).join(" ").trim() || order.customer.email,
    amountCents: order.totalCents,
    currency: "USD",
    receiptUrl: orderReceiptUrl(order.id)
  };

  await dispatchWebhookEvent({
    companyId: order.companyId,
    partnerProfileId: order.partnerProfileId ?? order.consultantProfile?.partnerProfileId,
    eventType: "payment.succeeded",
    payload
  });
  await dispatchWebhookEvent({
    companyId: order.companyId,
    partnerProfileId: order.partnerProfileId ?? order.consultantProfile?.partnerProfileId,
    eventType: "receipt.ready",
    payload
  });

  await processAgencyFeeTransfer({
    orderId: order.id,
    paymentIntentId: providerTransactionId,
    chargeId,
    livemode,
    metadataMode,
    rawEvent
  });
}

async function markOrderFailed(orderId: string, providerTransactionId: string | null, eventType: string, rawEvent: unknown) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { customer: true, consultantProfile: true }
  });
  if (!order) return;

  await prisma.order.update({
    where: { id: order.id },
    data: { paymentStatus: "FAILED" }
  });
  await prisma.paymentTransaction.create({
    data: {
      companyId: order.companyId,
      orderId: order.id,
      providerCode: "stripe",
      providerTransactionId,
      amountCents: order.totalCents,
      status: "FAILED",
      eventType,
      rawEvent: jsonSafe(rawEvent)
    }
  });

  await dispatchWebhookEvent({
    companyId: order.companyId,
    partnerProfileId: order.partnerProfileId ?? order.consultantProfile?.partnerProfileId,
    eventType: "payment.failed",
    payload: {
      provider: "stripe",
      providerTransactionId,
      orderId: order.id,
      customerId: order.customerId,
      customerEmail: order.customer.email,
      customerPhone: phoneForWebhook(order.customer.phone),
      amountCents: order.totalCents,
      currency: "USD"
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
      if (event.type === "checkout.session.expired") {
        if (event.livemode !== event.data.object.livemode || !config.secretKey || !config.webhookSecret) throw new Error("RX_SESSION_MISMATCH");
        new Stripe(config.secretKey).webhooks.constructEvent(payload, signature!, config.webhookSecret);
        await closeExpiredRxOrder(prisma, event.data.object);
        return NextResponse.json({received:true, status:"EXPIRED"});
      }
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

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.orderId;
    if (orderId) {
      await markOrderCaptured({
        orderId,
        providerTransactionId: typeof session.payment_intent === "string" ? session.payment_intent : null,
        eventType: event.type,
        rawEvent: event,
        livemode: session.livemode,
        metadataMode: session.metadata?.stripeMode
      });
    }
  }

  if (event.type === "payment_intent.succeeded") {
    const paymentIntent = event.data.object as Stripe.PaymentIntent;
    const orderId = paymentIntent.metadata.orderId;
    if (orderId) {
      await saveStripePaymentMethod(paymentIntent);
      await markOrderCaptured({
        orderId,
        providerTransactionId: paymentIntent.id,
        eventType: event.type,
        rawEvent: event,
        chargeId: typeof paymentIntent.latest_charge === "string" ? paymentIntent.latest_charge : paymentIntent.latest_charge?.id,
        livemode: paymentIntent.livemode,
        metadataMode: paymentIntent.metadata.stripeMode
      });
    }
  }

  if (event.type === "payment_intent.payment_failed") {
    const paymentIntent = event.data.object as Stripe.PaymentIntent;
    const orderId = paymentIntent.metadata.orderId;
    if (orderId) {
      await markOrderFailed(orderId, paymentIntent.id, event.type, event);
    }
  }

  if (event.type === "charge.refunded") {
    const charge = event.data.object as Stripe.Charge;
    const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
    const transaction = paymentIntentId
      ? await prisma.paymentTransaction.findFirst({
          where: { providerCode: "stripe", providerTransactionId: paymentIntentId },
          include: { order: true }
        })
      : null;

    if (transaction?.order) {
      await prisma.order.update({
        where: { id: transaction.orderId },
        data: {
          paymentStatus: "REFUNDED",
          orderStatus: "REFUNDED",
          orderPipelineStage: "DEFERRED",
          orderPipelineUpdatedAt: new Date(),
          commissionStatus: "REJECTED"
        }
      });
      await prisma.commission.updateMany({
        where: { orderId: transaction.orderId },
        data: { status: "REJECTED" }
      });
      await prisma.commissionSplit.updateMany({
        where: { orderId: transaction.orderId },
        data: { status: "REJECTED" }
      });
      await prisma.paymentTransaction.create({
        data: {
          companyId: transaction.companyId,
          orderId: transaction.orderId,
          providerCode: "stripe",
          providerTransactionId: charge.id,
          amountCents: charge.amount_refunded,
          status: "REFUNDED",
          eventType: event.type,
          rawEvent: jsonSafe(event)
        }
      });
      await processAgencyFeeReversal({
        orderId: transaction.orderId,
        refundedAmountCents: charge.amount_refunded,
        livemode: charge.livemode,
        rawEvent: event
      });
    }
  }

  return NextResponse.json({ received: true, provider: "stripe", event: event.type });
}

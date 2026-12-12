import { managedVisit } from "@/lib/qualiphy/store-mode";
import type { Prisma } from "@prisma/client";
import type Stripe from "stripe";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { companyAdminUserIds, moneyFromCents, notifyUsers, orderRecipientUserIds, personDisplayName } from "@/lib/notifications";
import { phoneForWebhook } from "@/lib/phone";
import { orderReceiptUrl } from "./short-links";
import { getCompanyStripeMode } from "./stripe-config";
import { prepareAgencyFee } from "./agency-fee";
import { RX_PAYMENT_SOURCE } from "./rx-stripe-policy";

function record(value: Prisma.JsonValue | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function stripeId(value?: string | { id: string } | null) {
  return typeof value === "string" ? value : value?.id;
}

async function lockPayment(tx: Prisma.TransactionClient, orderId: string, intent: string) {
  // A PaymentIntent can produce several event IDs. Serialize by both provider
  // identity and order so different intents cannot capture the same order either.
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${intent}, 0))`;
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${orderId}::uuid FOR UPDATE`;
}

export async function recordPortalPayment(event: Stripe.Event) {
  const object = event.data.object as Stripe.Checkout.Session | Stripe.PaymentIntent;
  const metadata = object.metadata;
  if (!metadata?.orderId) return null;
  const orderId = z.string().uuid().parse(metadata.orderId);
  const session = object.object === "checkout.session" ? object : null;
  const intent = object.object === "payment_intent" ? object : null;
  const intentId = intent?.id ?? stripeId(session?.payment_intent);
  const failed = event.type === "payment_intent.payment_failed";
  const mode = event.livemode ? "live" : "test";
  if (session && session.payment_status !== "paid") return null;
  if (event.account || !intentId?.startsWith("pi_") || object.livemode !== event.livemode ||
      (metadata.stripeMode && metadata.stripeMode !== mode) || object.currency !== "usd" ||
      (!!session !== event.type.startsWith("checkout.session.")) ||
      (session && session.mode !== "payment") || (intent && !failed && intent.status !== "succeeded"))
    throw new Error("PORTAL_PAYMENT_MISMATCH");

  if (!z.string().uuid().safeParse(metadata.companyId).success || !metadata.customerId || metadata.stripeMode !== mode)
    throw new Error("PORTAL_METADATA_REQUIRED");
  const companyMode = await getCompanyStripeMode(metadata.companyId);
  return prisma.$transaction(async tx => {
    await lockPayment(tx, orderId, intentId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: {
      customer: true, consultantProfile: true, partnerProfile: true, managerProfile: true, groupLeaderProfile: true
    } });
    const provider = record(record(order.referralMetadata).paymentProvider);
    if (order.paymentProviderCode !== "stripe" || order.referralSource === RX_PAYMENT_SOURCE ||
        order.companyId !== metadata.companyId || order.customer.companyId !== order.companyId ||
        order.customerId !== metadata.customerId ||
        (provider.providerCustomerId && provider.providerCustomerId !== stripeId(object.customer)) ||
        order.totalCents <= 0 || (session ? session.amount_total : intent?.amount) !== order.totalCents ||
        (intent && !failed && intent.amount_received !== order.totalCents))
      throw new Error("PORTAL_ORDER_MISMATCH");
    const checkout = await tx.paymentTransaction.findFirst({ where: {
      companyId: order.companyId, orderId, providerCode: "stripe", eventType: "checkout.session.created"
    }, orderBy: { createdAt: "desc" } });
    if(order.referralSource==="portal_store" && (!checkout || event.livemode)) throw new Error("STORE_CHECKOUT_REQUIRED");
    const checkoutId = checkout?.providerTransactionId ?? provider.providerSessionId;
    const stored = record(checkout?.rawEvent);
    if ((session && checkoutId !== session.id) || (checkout && checkout.amountCents !== order.totalCents) ||
        (typeof stored.livemode === "boolean" && stored.livemode !== event.livemode) ||
        (typeof stored.payment_intent === "string" && stored.payment_intent !== intentId) ||
        (typeof stored.customer === "string" && stripeId(object.customer) !== stored.customer) ||
        (typeof stored.livemode !== "boolean" && companyMode !== mode))
      throw new Error("PORTAL_CHECKOUT_MISMATCH");

    const captures = await tx.paymentTransaction.findMany({ where: { status: "CAPTURED",
      OR: [{ orderId }, { providerCode: "stripe", providerTransactionId: intentId }]
    }, take: 2 });
    if (failed && (captures.length || !["PENDING", "AUTHORIZED"].includes(order.paymentStatus))) return null;
    if (captures.length) {
      const capture = captures[0];
      const proof = record(capture.rawEvent);
      if (captures.length !== 1 || capture.orderId !== orderId || capture.companyId !== order.companyId ||
          capture.providerTransactionId !== intentId || capture.amountCents !== order.totalCents ||
          capture.providerCode !== "stripe" || proof.livemode !== event.livemode) throw new Error("PORTAL_CAPTURE_REVIEW_REQUIRED");
      // Older captures have no work manifest. Never resend historical receipts or fees.
      if (proof.source !== "portal_v1" || order.paymentStatus !== "CAPTURED") return null;
      return { orderId, store:order.referralSource==="portal_store", companyId: order.companyId, partnerProfileId: order.partnerProfileId,
        deliveryIds: z.array(z.string().uuid()).parse(proof.deliveryIds), paid: true };
    }
    if (!["PENDING", "AUTHORIZED", "FAILED"].includes(order.paymentStatus) ||
        ["CANCELLED", "REFUNDED", "COMPLETED"].includes(order.orderStatus) || order.shippedAt ||
        order.orderPipelineStage !== "AWAITING_PAYMENT") throw new Error("PORTAL_PAYMENT_REVIEW_REQUIRED");

    const now = new Date();
    const deliveryIds: string[] = [];
    await tx.order.update({ where: { id: orderId }, data: failed ? { paymentStatus: "FAILED" } : {
      paymentStatus: "CAPTURED", orderStatus: "PROCESSING", orderPipelineStage: "NEW_SALE", orderPipelineUpdatedAt: now
    } });
    const customerName = personDisplayName(order.customer);
    if (!failed) {
      await tx.customer.update({ where: { id: order.customerId }, data: {
        lifetimeValueCents: { increment: order.totalCents }, lastPurchaseAt: now, pipelineStage: "NEW_SALE", pipelineUpdatedAt: now
      } });
      await prepareAgencyFee(tx, order, intentId, event.livemode);
      const admins = await companyAdminUserIds(tx, order.companyId);
      const metadata = { type: "order_payment", orderId, customerId: order.customerId, stage: "NEW_SALE", amountCents: order.totalCents };
      await notifyUsers(tx, [
        ...orderRecipientUserIds(order).map(userId => ({ userId, title: "Payment received",
          body: `${customerName}'s order is paid and now pending clinical review.`, metadata })),
        ...admins.map(userId => ({ userId, title: "New sale ready for Exam",
          body: managedVisit(order) ? "Payment captured. The store manages the consultation invitation." : `${customerName} paid ${moneyFromCents(order.totalCents)}. Start the Exam workflow.`, metadata }))
      ]);
    }
    const events = failed ? ["payment.failed"] : ["payment.succeeded", "receipt.ready"];
    const endpoints = await tx.webhookEndpoint.findMany({ where: { companyId: order.companyId, isActive: true,
      events: { hasSome: events }, OR: [{ partnerProfileId: null }, { partnerProfileId: order.partnerProfileId }] } });
    for (const endpoint of endpoints) for (const eventType of events) {
      if (!endpoint.events.includes(eventType)) continue;
      const row = await tx.webhookDelivery.create({ data: {
        companyId: order.companyId, endpointId: endpoint.id, eventType, payload: {
          provider: "stripe", providerTransactionId: intentId, orderId, customerId: order.customerId,
          customerEmail: order.customer.email, customerPhone: phoneForWebhook(order.customer.phone),
          amountCents: order.totalCents, currency: "USD", ...(!failed ? { customerName, receiptUrl: orderReceiptUrl(orderId) } : {})
        }
      } });
      deliveryIds.push(row.id);
    }
    await tx.paymentTransaction.create({ data: { companyId: order.companyId, orderId, providerCode: "stripe",
      providerTransactionId: intentId, amountCents: order.totalCents, status: failed ? "FAILED" : "CAPTURED",
      eventType: event.type, rawEvent: { source: "portal_v1", eventId: event.id, livemode: event.livemode, deliveryIds }
    } });
    return { orderId, store:order.referralSource==="portal_store", companyId: order.companyId, partnerProfileId: order.partnerProfileId, deliveryIds, paid: !failed };
  });
}

// Checkout reports the cumulative refund. The two admin screens can also
// confirm a full refund. Lock the same intent in all three paths.
export async function recordPortalRefund(input: {
  intentId: string; reference: string; livemode: boolean; amount: number; cumulative: number;
  orderId?: string; companyId?: string; eventId?: string; actorId?: string
}) {
  const { intentId, reference, livemode, amount, cumulative, eventId, actorId } = input;
  if (!intentId.startsWith("pi_") || !Number.isSafeInteger(cumulative) || cumulative <= 0 || cumulative > amount ||
      (!eventId && (!actorId || cumulative !== amount))) throw new Error("PORTAL_REFUND_MISMATCH");
  const capture = await prisma.paymentTransaction.findFirst({ where: {
    providerCode: "stripe", providerTransactionId: intentId, status: "CAPTURED"
  } });
  if (!capture) {
    if (!input.orderId && !input.companyId && eventId) return null;
    throw new Error("PORTAL_CAPTURE_REQUIRED");
  }
  const { orderId, companyId } = capture;
  if ((input.orderId && input.orderId !== orderId) || (input.companyId && input.companyId !== companyId) ||
      capture.amountCents !== amount || record(capture.rawEvent).livemode !== livemode) throw new Error("PORTAL_REFUND_IDENTITY");
  return prisma.$transaction(async tx => {
    await lockPayment(tx, orderId, intentId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.companyId !== companyId || order.totalCents !== amount || order.referralSource === RX_PAYMENT_SOURCE ||
        order.paymentProviderCode !== "stripe" || !["CAPTURED", "REFUNDED"].includes(order.paymentStatus))
      throw new Error("PORTAL_REFUND_REVIEW_REQUIRED");
    const prior = await tx.paymentTransaction.aggregate({ where: { orderId, status: "REFUNDED" }, _sum: { amountCents: true } });
    const previous = prior._sum.amountCents ?? 0;
    if (previous > amount) throw new Error("PORTAL_REFUND_REVIEW_REQUIRED");
    if (previous >= cumulative) return orderId;
    const full = cumulative === amount;
    await tx.paymentTransaction.create({ data: {
      orderId, companyId, providerCode: "stripe", providerTransactionId: reference, amountCents: cumulative - previous,
      status: "REFUNDED", eventType: eventId ? "charge.refunded.delta" : "order.deferred_refund",
      rawEvent: { source: "portal_v1", eventId: eventId ?? null, livemode, cumulative, intentId }
    } });
    const status = full ? "REJECTED" : "PENDING";
    const unpaid = { orderId, status: { in: ["PENDING", "APPROVED"] as ("PENDING" | "APPROVED")[] }, paidAt: null };
    const paid = await tx.commissionSplit.count({ where: { orderId, status: "PAID" } });
    await tx.commission.updateMany({ where: unpaid, data: { status } });
    await tx.commissionSplit.updateMany({ where: { ...unpaid, payoutTransfer: null }, data: { status } });
    await tx.order.update({ where: { id: orderId }, data: {
      ...(order.commissionStatus !== "PAID" && order.commissionStatus !== "REJECTED" ? { commissionStatus: status } : {}),
      ...(full ? { paymentStatus: "REFUNDED", orderStatus: "REFUNDED",
        ...(!order.shippedAt && order.orderPipelineStage !== "SHIPPED" ? { orderPipelineStage: "DEFERRED", orderPipelineUpdatedAt: new Date() } : {})
      } : {})
    } });
    if(managedVisit(order)){
      const stopped=await tx.storeConsultation.updateMany({where:{orderId,state:{not:"STOPPED"}},data:{state:"STOPPED",meetingUrl:null}});
      if(stopped.count && !order.shippedAt){
        const ids=await companyAdminUserIds(tx,companyId);
        await notifyUsers(tx,ids.map(userId=>({userId,title:"Urgent · Stop fulfillment",body:"Refund recorded. Contact Qualiphy and the pharmacy to confirm the stop.",metadata:{type:"refund_review",orderId}})));
      }
    }
    const review = !full || paid > 0 || order.commissionStatus === "PAID";
    await tx.activityLog.create({ data: { companyId, customerId: order.customerId, userId: actorId,
      action: review ? "REFUND_COMMISSION_REVIEW_REQUIRED" : "ORDER_REFUNDED",
      metadata: { orderId, cumulative, delta: cumulative - previous, paidSplits: paid, reference }
    } });
    if (review) {
      const ids = await companyAdminUserIds(tx, companyId);
      await notifyUsers(tx, ids.map(userId => ({ userId, title: "Refund needs commission review",
        body: "Review the refund and any previous payouts before settling this order.", metadata: { type: "refund_review", orderId } })));
    }
    return orderId;
  });
}

export async function acceptPortalRefund(event: Stripe.ChargeRefundedEvent) {
  const charge = event.data.object;
  const intentId = stripeId(charge.payment_intent);
  if (!intentId) return null;
  if (event.account || charge.object !== "charge" || charge.livemode !== event.livemode || charge.currency !== "usd" ||
      !charge.paid || !charge.captured || !charge.id.startsWith("ch_")) throw new Error("PORTAL_REFUND_INVALID");
  return recordPortalRefund({ intentId, reference: charge.id, livemode: event.livemode, amount: charge.amount,
    cumulative: charge.amount_refunded, orderId: charge.metadata?.orderId, companyId: charge.metadata?.companyId, eventId: event.id });
}

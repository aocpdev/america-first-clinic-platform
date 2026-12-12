import { AGENCY_FEE_BPS, agencyFeeFromMarginCents } from "@/lib/discounts/calculations";
import type { Order, Prisma } from "@prisma/client";
import Stripe from "stripe";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { stripeRuntimeConfigForEvent } from "./stripe-config";

const operation = z.object({
  source: z.literal("portal_v1"), livemode: z.boolean(), paymentIntentId: z.string().startsWith("pi_"),
  destination: z.string().startsWith("acct_")
});

// Called inside the first capture transaction. Replays must never apply today's
// settings to an old order, even if a previous transfer was interrupted.
export async function prepareAgencyFee(tx: Prisma.TransactionClient, order: Order, paymentIntentId: string, livemode: boolean) {
  if (order.agencyFeeTransferId || await tx.agencyFeeTransaction.findFirst({ where: { orderId: order.id } })) return;
  const setting = await tx.agencyFeeSetting.findUnique({ where: { companyId: order.companyId } });
  // The destination controls transfers only. Existing transfer rows keep their original amounts.
  const feeBps = AGENCY_FEE_BPS;
  const sourceAmountCents = Math.max(0, order.grossMarginCents);
  const amountCents = agencyFeeFromMarginCents(sourceAmountCents, feeBps);
  const evidence = operation.safeParse({ source: "portal_v1", livemode, paymentIntentId, destination: setting?.stripeConnectedAccountId });
  const status = !amountCents ? "NOT_APPLICABLE" : !setting?.isEnabled ? "CONFIGURATION_REQUIRED"
    : !evidence.success || setting.basis !== "GROSS_MARGIN" ? "CONFIGURATION_REQUIRED"
    : "PENDING";
  await tx.order.update({ where: { id: order.id }, data: {
    agencyFeeCents: amountCents, agencyFeeBps: feeBps, agencyFeeStatus: status
  } });
  if (status !== "PENDING" || !evidence.success) return;
  await tx.agencyFeeTransaction.create({ data: {
    companyId: order.companyId, orderId: order.id, type: "TRANSFER", status, amountCents, feeBps,
    basis: "GROSS_MARGIN", sourceAmountCents, rawEvent: evidence.data
  } });
}

function client(livemode: boolean) {
  const config = stripeRuntimeConfigForEvent(livemode);
  if (!config.secretKey?.startsWith(`sk_${config.mode}_`)) throw new Error("STRIPE_MODE_REQUIRED");
  return new Stripe(config.secretKey, { timeout: 10000, maxNetworkRetries: 1 });
}

function requireFreshOperation(createdAt: Date) {
  if (Date.now() - createdAt.getTime() >= 23 * 3600000) throw new Error("AGENCY_FEE_REVIEW_REQUIRED");
}

// No remote calls inside DB transactions. Concurrent workers reuse one Stripe key
// and finalize only the row they reserved. Historical transfers are never reissued.
export async function reconcilePortalFee(orderId: string, livemode: boolean, injected?: Stripe) {
  const pending = await prisma.agencyFeeTransaction.findFirst({ where: { orderId, type: "TRANSFER", status: "PENDING" } });
  if (pending) {
    const proof = operation.parse(pending.rawEvent);
    if (proof.livemode !== livemode) throw new Error("AGENCY_MODE_MISMATCH");
    requireFreshOperation(pending.createdAt);
    const stripe = injected ?? client(livemode);
    const intent = await stripe.paymentIntents.retrieve(proof.paymentIntentId);
    const charge = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id;
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (!charge || intent.id !== proof.paymentIntentId || intent.status !== "succeeded" || intent.currency !== "usd" ||
        intent.livemode !== livemode || intent.metadata.orderId !== orderId || intent.metadata.companyId !== order.companyId ||
        intent.amount_received !== order.totalCents || pending.companyId !== order.companyId || pending.amountCents !== order.agencyFeeCents)
      throw new Error("AGENCY_PAYMENT_MISMATCH");
    const transfer = await stripe.transfers.create({
      amount: pending.amountCents, currency: "usd", destination: proof.destination, transfer_group: `order_${orderId}`,
      source_transaction: charge, metadata: { companyId: order.companyId, orderId, paymentIntentId: intent.id,
        source: "agency_fee", feeBps: String(pending.feeBps), stripeMode: livemode ? "live" : "test" }
    }, { idempotencyKey: `agency_fee_transfer_${orderId}` });
    if (transfer.amount !== pending.amountCents || transfer.destination !== proof.destination ||
        transfer.source_transaction !== charge || transfer.livemode !== livemode) throw new Error("AGENCY_TRANSFER_MISMATCH");
    await prisma.$transaction(async tx => {
      const saved = await tx.agencyFeeTransaction.updateMany({ where: { id: pending.id, status: "PENDING" },
        data: { status: "TRANSFERRED", stripeTransferId: transfer.id } });
      if (saved.count) await tx.order.update({ where: { id: orderId }, data: {
        agencyFeeStatus: "TRANSFERRED", agencyFeeTransferId: transfer.id
      } });
    });
  }

  // A newer refund can arrive while the previous reversal is still in flight.
  for (let i = 0; i < 3; i++) {
    const reversal = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${orderId}::uuid FOR UPDATE`;
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (!order.agencyFeeTransferId || !order.agencyFeeCents) return null;
      const rows = await tx.agencyFeeTransaction.findMany({ where: { orderId, type: "REVERSAL" } });
      const reversed = rows.reduce((n, row) => n + (row.status === "REVERSED" ? row.amountCents : 0), 0);
      const current = rows.find(row => row.status === "PENDING");
      if (current) return { row: current, target: reversed + current.amountCents };
      const refunded = await tx.paymentTransaction.aggregate({ where: { orderId, status: "REFUNDED" }, _sum: { amountCents: true } });
      const total = refunded._sum.amountCents ?? 0;
      if (total > order.totalCents || order.totalCents <= 0) throw new Error("AGENCY_REFUND_REVIEW_REQUIRED");
      const target = Math.round(order.agencyFeeCents * total / order.totalCents);
      if (target <= reversed) return null;
      const row = await tx.agencyFeeTransaction.create({ data: {
        companyId: order.companyId, orderId, type: "REVERSAL", status: "PENDING", amountCents: target - reversed,
        feeBps: order.agencyFeeBps, basis: "GROSS_MARGIN", sourceAmountCents: Math.max(0, order.grossMarginCents),
        stripeTransferId: order.agencyFeeTransferId, rawEvent: { source: "portal_v1", target, livemode }
      } });
      return { row, target };
    });
    if (!reversal) return;
    const { row, target } = reversal;
    requireFreshOperation(row.createdAt);
    const proof = row.rawEvent as Prisma.JsonObject;
    if (!row.stripeTransferId || proof?.source !== "portal_v1" || proof.target !== target || proof.livemode !== livemode)
      throw new Error("AGENCY_REVERSAL_REVIEW_REQUIRED");
    const result = await (injected ?? client(livemode)).transfers.createReversal(row.stripeTransferId, {
      amount: row.amountCents, metadata: { companyId: row.companyId, orderId, source: "agency_fee_refund_reversal", stripeMode: livemode ? "live" : "test" }
    }, { idempotencyKey: `agency_fee_reversal_${orderId}_${target}` });
    if (result.amount !== row.amountCents || result.transfer !== row.stripeTransferId) throw new Error("AGENCY_REVERSAL_MISMATCH");
    await prisma.$transaction(async tx => {
      const saved = await tx.agencyFeeTransaction.updateMany({ where: { id: row.id, status: "PENDING" },
        data: { status: "REVERSED", stripeReversalId: result.id } });
      if (!saved.count) return;
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      await tx.order.update({ where: { id: orderId }, data: {
        agencyFeeStatus: target === order.agencyFeeCents ? "REVERSED" : "PARTIALLY_REVERSED", agencyFeeReversalId: result.id
      } });
    });
  }
  throw new Error("AGENCY_RETRY_REQUIRED");
}

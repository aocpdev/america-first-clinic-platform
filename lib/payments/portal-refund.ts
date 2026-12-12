import { prisma } from "@/lib/db/prisma";
import { recordPortalRefund } from "./portal-stripe";
import { getCompanyStripeMode } from "./stripe-config";
import { getPaymentProvider } from "./registry";
import { RX_PAYMENT_SOURCE } from "./rx-stripe-policy";
import { reconcilePortalFee } from "./agency-fee";

// Both admin entry points use the same Stripe key and the same refund ledger
// as the callback. A partial refund needs a separate review of the balance.
export async function refundDeferredOrder(orderId: string, companyId: string, actorId: string) {
  const order = await prisma.order.findFirstOrThrow({ where: { id: orderId, companyId },
    include: { paymentTransactions: { where: { status: { in: ["CAPTURED", "REFUNDED"] } } } } });
  const [capture] = order.paymentTransactions;
  const raw = capture?.rawEvent;
  const livemode = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.livemode : undefined;
  if (order.paymentProviderCode !== "stripe" || order.referralSource === RX_PAYMENT_SOURCE ||
      order.shippedAt || order.orderPipelineStage === "SHIPPED" || order.paymentStatus !== "CAPTURED" ||
      order.paymentTransactions.length !== 1 || capture?.status !== "CAPTURED" || capture.companyId !== companyId ||
      capture.providerCode !== "stripe" || capture.amountCents !== order.totalCents ||
      !capture.providerTransactionId?.startsWith("pi_") || typeof livemode !== "boolean" ||
      livemode !== ((await getCompanyStripeMode(companyId)) === "live")) return false;

  const refund = await getPaymentProvider("stripe").refundPayment({
    companyId, transactionId: capture.providerTransactionId, amount: { amount: order.totalCents, currency: "USD" },
    reason: "requested_by_customer"
  });
  if (!refund.providerTransactionId || refund.status !== "refunded") return false;
  await recordPortalRefund({ orderId, companyId, actorId, intentId: capture.providerTransactionId, livemode,
    reference: refund.providerTransactionId, amount: order.totalCents, cumulative: order.totalCents });
  await reconcilePortalFee(orderId, livemode);
  return true;
}

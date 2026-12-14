import Stripe from "stripe";
import { isDeepStrictEqual } from "node:util";
import type { Prisma, PrismaClient } from "@prisma/client";
import { stripeRuntimeConfig, type StripeRuntimeConfig } from "./stripe-config";
import {
  assertRxStripeConfiguration,
  rxCheckoutParameters,
  rxPaymentContractSchema,
  type RxPaymentContract,
} from "./rx-stripe-policy";
import { rxCheckoutCanCharge } from "./rx-checkout-release";

type Gateway = {
  retrieve?: (id: string) => Promise<Stripe.Checkout.Session>;
  create(
    params: Stripe.Checkout.SessionCreateParams,
    key: string,
  ): Promise<Pick<Stripe.Checkout.Session, "id" | "url" | "livemode" | "status">>;
};
type Dependencies = {
  enabled: boolean;
  catalogPreview: boolean;
  configuration: (mode: "live" | "test") => StripeRuntimeConfig;
  gateway: (config: StripeRuntimeConfig) => Gateway;
};
function defaults(): Dependencies {
  return {
    enabled: rxCheckoutCanCharge(),
    catalogPreview: Boolean(process.env.LOCAL_CATALOG_SOURCE_URL),
    configuration: stripeRuntimeConfig,
    gateway: (config) => {
      const stripe = new Stripe(config.secretKey!);
      return {
        retrieve: (id) => stripe.checkout.sessions.retrieve(id),
        create: (params, key) => stripe.checkout.sessions.create(params, { idempotencyKey: key }),
      };
    },
  };
}

/** Only called with an order scoped by the server. Never accept client IDs here. */
export async function createRxStripeCheckout(
  db: PrismaClient,
  input: { companyId: string; customerId: string; orderId: string },
  dependencies: Dependencies = defaults(),
) {
  if (!dependencies.enabled || dependencies.catalogPreview) throw new Error("RX_PAID_CHECKOUT_DISABLED");
  const prepared = await db.$transaction(async (tx) => {
    // Same lock order as commission settlement: customer first, then order.
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${input.customerId}::uuid AND "companyId"=${input.companyId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: input.orderId, companyId: input.companyId, customerId: input.customerId },
      include: {
        customer: true,
        items: { orderBy: { id: "asc" }, include: { product: { select: { title: true, rxVisible: true, active: true } } } },
      },
    });
    if (
      !order ||
      order.paymentStatus !== "PENDING" ||
      order.paymentProviderCode !== "stripe" ||
      order.referralSource !== "rx_checkout_v1"
    )
      throw new Error("RX_PENDING_ORDER_REQUIRED");
    // Pending orders can resume without building a new cart. Check before opening Stripe.
    if (order.items.some(({ product }) => !product.active || !product.rxVisible))
      throw new Error("PRODUCT_UNAVAILABLE");
    const snapshot = await tx.rxOrderCommission.findUnique({ where: { orderId: order.id } });
    if (
      !snapshot ||
      snapshot.companyId !== input.companyId ||
      snapshot.customerId !== input.customerId ||
      snapshot.status !== "AWAITING_PAYMENT"
    )
      throw new Error("RX_COMMISSION_SNAPSHOT_REQUIRED");
    if (snapshot.sellerRole === "AFFILIATE" && snapshot.basisCents !== Math.max(0, order.grossMarginCents))
      throw new Error("RX_PAYMENT_CONTRACT_CHANGED");
    // Reuse the established order flow for discount/shipping/tax policy before supporting these cases.
    if (order.discountCents || order.shippingCents || order.taxCents)
      throw new Error("RX_ADJUSTED_TOTAL_REVIEW_REQUIRED");
    const provider = await tx.paymentProvider.findUnique({
      where: { companyId_code: { companyId: input.companyId, code: "stripe" } },
    });
    if (!provider?.active || !provider.isDefault || !["live", "test"].includes(provider.mode))
      throw new Error("RX_STRIPE_PROVIDER_REQUIRED");
    const metadata =
      order.referralMetadata &&
      typeof order.referralMetadata === "object" &&
      !Array.isArray(order.referralMetadata)
        ? order.referralMetadata
        : {};
    const existing = metadata.rxCheckout ? rxPaymentContractSchema.parse(metadata.rxCheckout) : null;
    const contract: RxPaymentContract = existing ?? {
      version: 1,
      ...input,
      mode: provider.mode as "live" | "test",
      currency: "usd",
      totalCents: order.totalCents,
      grossMarginCents: order.grossMarginCents,
      createdAt: new Date().toISOString(),
      sessionId: null,
    };
    if (
      contract.companyId !== input.companyId ||
      contract.customerId !== input.customerId ||
      contract.orderId !== input.orderId ||
      contract.mode !== provider.mode ||
      contract.totalCents !== order.totalCents ||
      contract.grossMarginCents !== order.grossMarginCents
    )
      throw new Error("RX_PAYMENT_CONTRACT_CHANGED");
    // Stripe may discard idempotency keys after 24h. Never silently create a second session later.
    const config = dependencies.configuration(contract.mode);
    if (config.mode !== contract.mode) throw new Error("RX_STRIPE_CONFIGURATION_REQUIRED");
    assertRxStripeConfiguration(config);
    const params = rxCheckoutParameters(
      contract,
      order.items.map((item) => ({
        name: item.product.title,
        unitAmount: item.unitPriceCents,
        quantity: item.quantity,
      })),
      order.customer.email,
    );
    if (existing && !isDeepStrictEqual(metadata.rxCheckoutRequest, params))
      throw new Error("RX_PAYMENT_CONTRACT_CHANGED");
    if (!existing)
      await tx.order.update({
        where: { id: order.id },
        data: {
          referralMetadata: JSON.parse(
            JSON.stringify({ ...metadata, rxCheckout: contract, rxCheckoutRequest: params }),
          ) as Prisma.InputJsonValue,
        },
      });
    return { contract, config, params };
  });
  const gateway = dependencies.gateway(prepared.config);
  if (
    (!prepared.contract.sessionId || !gateway.retrieve) &&
    Date.now() - Date.parse(prepared.contract.createdAt) >= 23 * 60 * 60 * 1000
  )
    throw new Error("RX_CHECKOUT_RECONCILIATION_REQUIRED");
  const session =
    prepared.contract.sessionId && gateway.retrieve
      ? await gateway.retrieve(prepared.contract.sessionId)
      : await gateway.create(prepared.params, `rx_checkout_v1_${input.orderId}`);
  if (
    session.status === "expired" &&
    session.id === prepared.contract.sessionId &&
    "payment_status" in session
  ) {
    await closeExpiredRxOrder(db, session as Stripe.Checkout.Session);
    throw new Error("RX_SESSION_EXPIRED");
  }
  const sessionUrl = session.url ? new URL(session.url) : null;
  if (
    session.livemode !== (prepared.contract.mode === "live") ||
    session.status !== "open" ||
    !session.id.startsWith("cs_") ||
    sessionUrl?.protocol !== "https:" ||
    sessionUrl.hostname !== "checkout.stripe.com"
  )
    throw new Error("RX_CHECKOUT_SESSION_REVIEW_REQUIRED");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${input.customerId}::uuid AND "companyId"=${input.companyId}::uuid FOR UPDATE`;
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    if (order.paymentStatus !== "PENDING") throw new Error("RX_PENDING_ORDER_REQUIRED");
    const metadata = order.referralMetadata as Prisma.JsonObject;
    const contract = rxPaymentContractSchema.parse(metadata.rxCheckout);
    if (contract.sessionId && contract.sessionId !== session.id) throw new Error("RX_SESSION_MISMATCH");
    await tx.order.update({
      where: { id: order.id },
      data: {
        referralMetadata: {
          ...metadata,
          rxCheckout: { ...contract, sessionId: session.id },
        } as Prisma.InputJsonValue,
      },
    });
  });
  return { sessionId: session.id, url: session.url!, mode: prepared.contract.mode };
}

/** Only use the signed expiration event or a session returned by Stripe itself.
 * A cancelled redirect alone is never evidence of payment or expiration. */
export async function closeExpiredRxOrder(db: PrismaClient, session: Stripe.Checkout.Session) {
  if (
    session.status !== "expired" ||
    session.payment_status !== "unpaid" ||
    session.mode !== "payment" ||
    session.metadata?.source !== "rx_checkout_v1"
  )
    throw new Error("RX_EXPIRATION_UNCONFIRMED");
  const scope = rxPaymentContractSchema
    .pick({ companyId: true, customerId: true, orderId: true })
    .parse(session.metadata);
  return db.$transaction(async (tx) => {
    const { customerId, companyId, orderId } = scope;
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${customerId}::uuid AND "companyId"=${companyId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirstOrThrow({
      where: { id: orderId, customerId, companyId, referralSource: "rx_checkout_v1" },
    });
    const contract = rxPaymentContractSchema.parse((order.referralMetadata as Prisma.JsonObject).rxCheckout);
    if (
      contract.sessionId !== session.id ||
      contract.orderId !== order.id ||
      contract.companyId !== companyId ||
      contract.customerId !== customerId ||
      session.client_reference_id !== order.id ||
      (contract.mode === "live") !== session.livemode
    )
      throw new Error("RX_SESSION_MISMATCH");
    if (order.paymentStatus !== "PENDING") return;
    if (await tx.paymentTransaction.count({ where: { orderId, status: { in: ["AUTHORIZED", "CAPTURED"] } } }))
      throw new Error("RX_PAYMENT_REVIEW");
    await tx.order.update({
      where: { id: orderId },
      data: { orderStatus: "CANCELLED", paymentStatus: "FAILED", commissionStatus: "REJECTED" },
    });
    await tx.rxOrderCommission.updateMany({
      where: { orderId, status: "AWAITING_PAYMENT" },
      data: { status: "NOT_PAYABLE" },
    });
    await tx.commission.updateMany({
      where: { orderId, companyId, status: "PENDING" },
      data: { status: "REJECTED" },
    });
    await tx.commissionSplit.updateMany({
      where: { orderId, companyId, status: "PENDING" },
      data: { status: "REJECTED" },
    });
  });
}

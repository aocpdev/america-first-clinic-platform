import { consultationMode, managedVisit } from "@/lib/qualiphy/store-mode";
import { accountsEnabled, guestHash } from "./store-account";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { shopOrigin } from "./store-brand";
import { storeAddress } from "./store-host";
import { stripeRuntimeConfig } from "@/lib/payments/stripe-config";
import { StripeProvider } from "@/lib/payments/providers/stripe-provider";
import { normalizeDiscountCode } from "@/lib/discounts/calculations";
import { resolveStore, storesEnabled, seller } from "./store";
import { ensure } from "./catalog";
import { priceSale, basket } from "./pricing";
import { writeSale } from "./place-sale";
import { canAccessCustomerPortal } from "@/lib/customers/customer-access-policy";

const cart = z.object({
  code: z.string().min(1).max(160),
  revision: z.number().int().positive(),
  selectedItems: basket.refine((items) => items.length <= 100 && items.every((i) => i.quantity <= 99)),
  state: z.string().trim().length(2).toUpperCase(),
  couponCode: z.string().max(80).transform(normalizeDiscountCode),
});
const field = z.string().trim().min(1).max(120);
const checkout = cart.extend({
  requestId: z.string().uuid(),
  reviewedTotal: z.number().int().positive(),
  firstName: field,
  lastName: field,
  email: z.string().trim().toLowerCase().email().max(254),
  line1: field,
  line2: z.string().trim().max(120),
  city: field,
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/),
  accepted: z.literal(true),
});
export async function storeReady(tx: Prisma.TransactionClient, companyId: string) {
  if (
    !storesEnabled() ||
    process.env.PORTAL_STORE_TEST_CHECKOUT !== "true" ||
    process.env.VERCEL_ENV === "production"
  )
    return false;
  if (process.env.PORTAL_STORE_QUALIPHY && (!accountsEnabled() || !consultationMode())) return false;
  const config = stripeRuntimeConfig("test");
  if (!config.secretKey?.startsWith("sk_test_") || !config.webhookSecret?.startsWith("whsec_")) return false;
  const provider = await tx.paymentProvider.findUnique({
    where: { companyId_code: { companyId, code: "stripe" } },
  });
  const fee = await tx.agencyFeeSetting.findUnique({ where: { companyId } });
  return !!(
    provider?.isDefault &&
    provider.active &&
    provider.mode === "test" &&
    fee?.isEnabled &&
    fee.basis === "GROSS_MARGIN" &&
    fee.stripeConnectedAccountId?.startsWith("acct_")
  );
}
export async function previewStore(input: unknown) {
  const data = cart.parse(input);
  const ref = await resolveStore(prisma, data.code);
  ensure(ref, "access");
  const { companyId, partnerProfileId } = ref.owner;
  const { subtotalCents, discountCents, totalCents, terms } = await priceSale(prisma, {
    ...data,
    companyId,
    partnerProfileId,
    destination: { country: "US", state: data.state, revision: data.revision },
  });
  ensure(terms, "access");
  return { subtotalCents, discountCents, totalCents, ready: await storeReady(prisma, companyId) };
}

type Identity = Parameters<typeof canAccessCustomerPortal>[0];
export async function reserveStoreOrder(input: unknown, identity: Identity, proof?: string) {
  const d = checkout.parse(input);
  if (identity)
    ensure(identity.email_confirmed_at && identity.email?.trim().toLowerCase() === d.email, "identity");
  return prisma.$transaction(
    async (tx) => {
      const ref = await resolveStore(tx, d.code);
      ensure(ref && (await storeReady(tx, ref.owner.companyId)), "unavailable");
      const { companyId } = ref.owner;
      let owner = ref.owner;
      ensure(ref.settings.revision === d.revision, "catalog_changed");
      const fingerprint = createHash("sha256")
        .update(JSON.stringify([identity?.id ?? null, d]))
        .digest("hex");
      const prior = await tx.order.findFirst({
        where: {
          companyId,
          referralSource: "portal_store",
          referralMetadata: { path: ["store", "requestId"], equals: d.requestId },
        },
      });
      if (prior) {
        const stored = (prior.referralMetadata as { store: { fingerprint: string } }).store;
        ensure(
          stored.fingerprint === fingerprint &&
            prior.partnerProfileId === owner.partnerProfileId &&
            prior.paymentStatus === "PENDING" &&
            Date.now() - prior.createdAt.getTime() < 23 * 3600000,
          "conflict",
        );
        return { order: prior, email: d.email, code: d.code };
      }
      const email = { equals: d.email, mode: "insensitive" as const };
      const previous = await tx.customer.findMany({
        where: { companyId, email },
        include: { user: true },
        take: 2,
      });
      ensure(previous.length <= 1, "identity");
      let customerId: string;
      if (previous.length) {
        const customer = previous[0];
        ensure(canAccessCustomerPortal(identity, customer.user, customer, companyId), "identity");
        const original = await tx.order.findFirst({
          where: { companyId, customerId: customer.id, paymentStatus: "CAPTURED" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        // A different link on the same branded menu cannot take credit from the original seller.
        // Never silently switch catalogs, reassign an inactive seller or infer an owner from email.
        const initial = original ?? customer;
        ensure(
          initial.partnerProfileId === owner.partnerProfileId &&
            customer.partnerProfileId === owner.partnerProfileId,
          "identity",
        );
        const select = { userId: true };
        const assigned = initial.consultantProfileId
          ? await tx.consultantProfile.findUnique({ where: { id: initial.consultantProfileId }, select })
          : initial.groupLeaderProfileId
            ? await tx.groupLeaderProfile.findUnique({ where: { id: initial.groupLeaderProfileId }, select })
            : initial.managerProfileId
              ? await tx.managerProfile.findUnique({ where: { id: initial.managerProfileId }, select })
              : await tx.partnerProfile.findUnique({ where: { id: initial.partnerProfileId }, select });
        const first = assigned && (await seller(tx, assigned.userId, companyId));
        ensure(
          first &&
            first.owner.partnerProfileId === owner.partnerProfileId &&
            first.owner.consultantProfileId === initial.consultantProfileId &&
            (initial.consultantProfileId ||
              (first.owner.groupLeaderProfileId === initial.groupLeaderProfileId &&
                (initial.groupLeaderProfileId || first.owner.managerProfileId === initial.managerProfileId))),
          "identity",
        );
        owner = first.owner;
        customerId = customer.id;
      } else {
        ensure(!identity && !(await tx.user.count({ where: { email } })), "identity");
        customerId = (
          await tx.customer.create({
            data: {
              companyId,
              partnerProfileId: owner.partnerProfileId,
              consultantProfileId: owner.consultantProfileId,
              managerProfileId: owner.managerProfileId,
              groupLeaderProfileId: owner.groupLeaderProfileId,
              firstName: d.firstName,
              lastName: d.lastName,
              email: d.email,
              tags: [],
            },
          })
        ).id;
      }
      const mode = consultationMode();
      const result = await writeSale(tx, {
        ...owner,
        customerId,
        selectedItems: d.selectedItems,
        revision: d.revision,
        couponCode: d.couponCode,
        reviewedTotal: d.reviewedTotal,
        notes: "",
        providerCode: "stripe",
        paymentWorkflow: "store_checkout",
        pipelineStage: "AWAITING_PAYMENT",
        shippingAddressData: {
          line1: d.line1,
          line2: d.line2,
          city: d.city,
          state: d.state,
          country: "US",
          postalCode: d.postalCode,
        },
        persistedShippingAddressId: null,
        store: {
          fingerprint,
          ...(mode ? { consultation: true } : {}),
          ...(!identity && proof ? { guestHash: guestHash(proof, d.email) } : {}),
          code: d.code,
          sellerUserId: owner.actorUserId,
          requestId: d.requestId,
          acceptedAt: new Date().toISOString(),
          termsVersion: "portal-store-v1",
        },
      });
      if (mode) await tx.storeConsultation.create({ data: { orderId: result.order.id, mode, examId: 5359 } });
      return { order: result.order, email: d.email, code: d.code };
    },
    { isolationLevel: "Serializable" },
  );
}

// Only the new public checkout uses this path. Never return a receipt URL in lieu of Stripe.
export async function startStoreCheckout(
  input: unknown,
  identity: Identity,
  proof?: string,
  scope = { origin: shopOrigin(), custom: false },
) {
  const data = checkout.parse(input);
  const lang = z.object({ lang: z.enum(["en", "es"]).optional() }).parse(input).lang;
  const { order, email, code } = await reserveStoreOrder(data, identity, proof);
  const referrer = storeAddress(scope.origin, code, scope.custom);
  const result = await new StripeProvider().createCheckoutSession({
    orderId: order.id,
    companyId: order.companyId,
    customerId: order.customerId,
    successUrl: referrer + "?paid={CHECKOUT_SESSION_ID}" + (lang ? "&lang=" + lang : ""),
    cancelUrl: referrer + "?cancelled=1" + (lang ? "&lang=" + lang : ""),
    lineItems: [
      { name: "Online order", quantity: 1, unitAmount: { amount: order.totalCents, currency: "USD" } },
    ],
    storeTestEmail: email,
  });
  const session = z
    .object({
      id: z.string().startsWith("cs_test_"),
      customer: z.string(),
      livemode: z.literal(false),
      amount_total: z.literal(order.totalCents),
      currency: z.literal("usd"),
      url: z.string().url(),
      payment_intent: z.string().nullable(),
    })
    .parse(result.raw);
  ensure(new URL(session.url).origin === "https://checkout.stripe.com", "unavailable");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${order.id}::uuid FOR UPDATE`;
    const saved = await tx.paymentTransaction.findFirst({
      where: { orderId: order.id, eventType: "checkout.session.created" },
    });
    if (saved) {
      ensure(saved.providerTransactionId === session.id, "conflict");
      return;
    }
    await tx.paymentTransaction.create({
      data: {
        companyId: order.companyId,
        orderId: order.id,
        providerCode: "stripe",
        providerTransactionId: session.id,
        amountCents: order.totalCents,
        status: "PENDING",
        eventType: "checkout.session.created",
        rawEvent: { livemode: false, customer: session.customer, payment_intent: session.payment_intent },
      },
    });
  });
  return session.url;
}

export async function paymentConfirmed(code: string, session: string) {
  return Boolean(await confirmedOrder(code, session));
}
export async function confirmedOrder(code: string, session: string) {
  if (!/^cs_test_[a-zA-Z0-9_]{12,200}$/.test(session)) return false;
  const ref = await resolveStore(prisma, code);
  if (!ref) return false;
  const row = await prisma.paymentTransaction.findFirst({
    where: {
      companyId: ref.owner.companyId,
      providerCode: "stripe",
      providerTransactionId: session,
      eventType: "checkout.session.created",
      order: {
        referralSource: "portal_store",
        partnerProfileId: ref.owner.partnerProfileId,
        paymentStatus: "CAPTURED",
        referralMetadata: { path: ["store", "code"], equals: code },
      },
    },
    select: { orderId: true, order: { select: { referralSource: true, referralMetadata: true } } },
  });
  return row ? { id: row.orderId, managed: managedVisit(row.order) } : null;
}

import { consultationMode } from "@/lib/qualiphy/store-mode";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { canAccessCustomerPortal } from "@/lib/customers/customer-access-policy";
import { resolveStore, storesEnabled } from "./store";

export const accountsEnabled = () => storesEnabled() && process.env.PORTAL_STORE_ACCOUNTS === "true";
type Identity = Parameters<typeof canAccessCustomerPortal>[0];
type Tx = Prisma.TransactionClient;
type Owner = { companyId: string; partnerProfileId: string };
export const guestHash = (secret: string, email: string) =>
  createHash("sha256")
    .update(secret + "\n" + email.trim().toLowerCase())
    .digest("hex");

export async function customerFor(tx: Tx, owner: Owner, identity: Identity) {
  if (!identity?.email_confirmed_at || !identity.email) return null;
  const user = await tx.user.findUnique({
    where: { authUserId: identity.id },
    select: {
      id: true,
      authUserId: true,
      companyId: true,
      role: true,
      status: true,
      isActive: true,
      email: true,
      customer: {
        select: {
          id: true,
          userId: true,
          companyId: true,
          partnerProfileId: true,
          email: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });
  const buyer = user?.customer;
  if (
    !buyer ||
    buyer.partnerProfileId !== owner.partnerProfileId ||
    !canAccessCustomerPortal(identity, user, buyer, owner.companyId)
  )
    return null;
  return buyer;
}

export async function storeContact(code: string, identity: Identity) {
  if (!accountsEnabled() || !identity) return null;
  const ref = await resolveStore(prisma, code);
  const buyer = ref && (await customerFor(prisma, ref.owner, identity));
  return buyer
    ? { email: buyer.email, firstName: buyer.firstName ?? "", lastName: buyer.lastName ?? "" }
    : null;
}

// Never claim an older record from an email match. The original checkout browser
// and the verified mailbox must both be present for a first-time guest.
async function eligible(tx: Tx, owner: Owner, email: string, proof?: string) {
  const match = { equals: email, mode: "insensitive" as const };
  const buyers = await tx.customer.findMany({
    where: { companyId: owner.companyId, email: match },
    take: 2,
    select: { id: true, userId: true, partnerProfileId: true },
  });
  const buyer = buyers[0];
  if (buyers.length !== 1 || buyer.partnerProfileId !== owner.partnerProfileId) return null;
  if (buyer.userId) {
    const active = await tx.user.findFirst({
      where: {
        id: buyer.userId,
        companyId: owner.companyId,
        email: match,
        role: "CUSTOMER",
        status: "ACTIVE",
        isActive: true,
      },
      select: { id: true },
    });
    return active ? buyer : null;
  }
  if (!proof || !/^[0-9a-f]{64}$/.test(proof) || (await tx.user.count({ where: { email: match } })))
    return null;
  const paid = await tx.order.findFirst({
    where: {
      ...ownerScope(owner),
      customerId: buyer.id,
      referralSource: "portal_store",
      paymentStatus: "CAPTURED",
      createdAt: { gte: new Date(Date.now() - 86400000) },
      referralMetadata: { path: ["store", "guestHash"], equals: guestHash(proof, email) },
    },
    select: { id: true },
  });
  return paid && (await tx.order.count({ where: { customerId: buyer.id } })) === 1 ? buyer : null;
}
function ownerScope({ companyId, partnerProfileId }: Owner) {
  return { companyId, partnerProfileId };
}

export async function accountChallenge(code: string, email: string, proof?: string) {
  if (!accountsEnabled()) return null;
  const ref = await resolveStore(prisma, code);
  if (!ref) return null;
  const buyer = await eligible(prisma, ref.owner, email, proof);
  return buyer ? { create: !buyer.userId } : null;
}
export async function verifyAccount(code: string, identity: Identity, proof?: string) {
  if (!accountsEnabled() || !identity?.email_confirmed_at || !identity.email) return false;
  const email = identity.email.trim().toLowerCase();
  return prisma.$transaction(
    async (tx) => {
      const ref = await resolveStore(tx, code);
      if (!ref) return false;
      const { owner } = ref;
      const buyer = await eligible(tx, owner, email, proof);
      if (!buyer) return false;
      if (buyer.userId) return !!(await customerFor(tx, owner, identity));
      if (await tx.user.count({ where: { authUserId: identity.id } })) return false;
      const user = await tx.user.create({
        data: {
          email,
          authUserId: identity.id,
          companyId: owner.companyId,
          role: "CUSTOMER",
          emailVerifiedAt: new Date(),
        },
      });
      const linked = await tx.customer.updateMany({
        where: { id: buyer.id, userId: null, ...ownerScope(owner) },
        data: { userId: user.id },
      });
      if (linked.count !== 1) throw Error("Customer already linked");
      await tx.auditLog.create({
        data: {
          companyId: owner.companyId,
          userId: user.id,
          resource: "Customer",
          resourceId: buyer.id,
          action: "STORE_GUEST_LINKED",
        },
      });
      return true;
    },
    { isolationLevel: "Serializable" },
  );
}

const summary = {
  id: true,
  createdAt: true,
  totalCents: true,
  paymentStatus: true,
  orderStatus: true,
  orderPipelineStage: true,
  shippedAt: true,
  items: {
    orderBy: { id: "asc" },
    select: { quantity: true, totalCents: true, product: { select: { title: true } } },
  },
} satisfies Prisma.OrderSelect;

export async function readAccount(code: string, identity: Identity, page = 1, orderId?: string) {
  if (!accountsEnabled() || !identity || !Number.isSafeInteger(page) || page < 1 || page > 10000) return null;
  return prisma.$transaction(
    async (tx) => {
      const ref = await resolveStore(tx, code);
      if (!ref) return null;
      const customer = await customerFor(tx, ref.owner, identity);
      if (!customer) return null;
      const where = {
        ...ownerScope(ref.owner),
        customerId: customer.id,
        orderStatus: { not: "DRAFT" as const },
      };
      const size = 6;
      const rows = orderId
        ? []
        : await tx.order.findMany({
            where,
            select: summary,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip: (page - 1) * size,
            take: size + 1,
          });
      const detail =
        orderId && z.string().uuid().safeParse(orderId).success
          ? await tx.order.findFirst({
              where: { ...where, id: orderId },
              select: {
                ...summary,
                subtotalCents: true,
                discountCents: true,
                taxCents: true,
                shippingCents: true,
                shippingCarrier: true,
                shippingTrackingCode: true,
              },
            })
          : null;
      const mode = consultationMode();
      const ids = detail ? [detail.id] : rows.map((row) => row.id);
      const visits =
        mode && ids.length
          ? await tx.storeConsultation.findMany({
              where: {
                orderId: { in: ids },
                mode,
                order: {
                  ...where,
                  referralSource: "portal_store",
                  paymentStatus: "CAPTURED",
                  orderStatus: "PROCESSING",
                  shippedAt: null,
                  paymentTransactions: { none: { status: "REFUNDED" } },
                },
              },
              select: { orderId: true, state: true, updatedAt: true },
            })
          : [];
      const states = new Map(
        visits.map((v) => [
          v.orderId,
          ["SENDING", "WAITING"].includes(v.state) && Date.now() - v.updatedAt.getTime() > 120000
            ? "REVIEW"
            : v.state,
        ]),
      );
      return {
        firstName: customer.firstName,
        orders: rows.slice(0, size).map((row) => ({ ...row, visit: states.get(row.id) })),
        hasNext: rows.length > size,
        detail: detail ? { ...detail, visit: states.get(detail.id) } : null,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export type StoreAccount = NonNullable<Awaited<ReturnType<typeof readAccount>>>;

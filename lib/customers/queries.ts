import type { Prisma } from "@prisma/client";
import { orderListInclude } from "@/lib/orders/queries";

export const customerRecordInclude = {
  consultantProfile: {
    include: {
      user: true,
      partnerProfile: { include: { user: true } },
      groupLeaderProfile: { include: { user: true } }
    }
  },
  partnerProfile: { include: { user: true } },
  groupLeaderProfile: { include: { user: true } },
  orders: {
    include: orderListInclude,
    orderBy: { createdAt: "desc" }
  },
  addresses: {
    orderBy: [{ isDefault: "desc" }, { lastUsedAt: "desc" }, { createdAt: "desc" }]
  }
} satisfies Prisma.CustomerInclude;

export type CustomerRecordPayload = Prisma.CustomerGetPayload<{ include: typeof customerRecordInclude }>;

export const customerListInclude = {
  consultantProfile: {
    include: {
      user: true,
      partnerProfile: { include: { user: true } },
      groupLeaderProfile: { include: { user: true } }
    }
  },
  partnerProfile: { include: { user: true } },
  groupLeaderProfile: { include: { user: true } },
  orders: {
    select: {
      id: true,
      paymentStatus: true,
      totalCents: true,
      createdAt: true
    },
    orderBy: { createdAt: "desc" }
  }
} satisfies Prisma.CustomerInclude;

export type CustomerListPayload = Prisma.CustomerGetPayload<{ include: typeof customerListInclude }>;

function personName(person: { firstName: string | null; lastName: string | null; email?: string }) {
  return [person.firstName, person.lastName].filter(Boolean).join(" ").trim() || person.email || "Unassigned";
}

export function customerDisplayName(customer: { firstName: string | null; lastName: string | null; email: string }) {
  return personName(customer);
}

export function mapCustomerRecord(customer: CustomerRecordPayload, scoped = false) {
  const paid = customer.orders.filter(order => order.paymentStatus === "CAPTURED");
  const partnerProfile = customer.partnerProfile;
  const groupLeaderProfile = customer.groupLeaderProfile;

  return {
    id: customer.id,
    firstName: customer.firstName,
    lastName: customer.lastName,
    email: customer.email,
    phone: customer.phone,
    dateOfBirth: customer.dateOfBirth,
    birthSex: customer.birthSex,
    pipelineStage: customer.pipelineStage,
    tags: customer.tags,
    notes: customer.notes,
    lifetimeValueCents: scoped ? paid.reduce((total, order) => total + order.totalCents, 0) : customer.lifetimeValueCents,
    lastPurchaseAt: scoped ? paid[0]?.createdAt ?? null : customer.lastPurchaseAt,
    consultantName: customer.consultantProfile ? personName(customer.consultantProfile.user) : null,
    leaderName: groupLeaderProfile?.displayName ?? (groupLeaderProfile ? personName(groupLeaderProfile.user) : null),
    partnerName: partnerProfile?.companyName ?? partnerProfile?.displayName ?? (partnerProfile ? personName(partnerProfile.user) : null),
    orders: customer.orders,
    addresses: customer.addresses
  };
}

export function mapCustomerRows(customers: CustomerListPayload[], scoped = false) {
  return customers.map((customer) => {
    const partnerProfile = customer.partnerProfile;
    const groupLeaderProfile = customer.groupLeaderProfile;
    const orderTotalCents = customer.orders.reduce((sum, order) => sum + (!scoped || order.paymentStatus === "CAPTURED" ? order.totalCents : 0), 0);
    const lastOrder = customer.orders[0] ?? null;

    return {
      id: customer.id,
      name: customerDisplayName(customer),
      email: customer.email,
      phone: customer.phone,
      pipelineStage: customer.pipelineStage,
      consultantName: customer.consultantProfile ? personName(customer.consultantProfile.user) : "Unassigned",
      leaderName: groupLeaderProfile?.displayName ?? (groupLeaderProfile ? personName(groupLeaderProfile.user) : "No leader"),
      partnerName: partnerProfile?.companyName ?? partnerProfile?.displayName ?? (partnerProfile ? personName(partnerProfile.user) : "No partner"),
      ordersCount: customer.orders.length,
      revenueCents: scoped ? orderTotalCents : customer.lifetimeValueCents || orderTotalCents,
      lastOrderAt: lastOrder?.createdAt ?? (scoped ? null : customer.lastPurchaseAt)
    };
  });
}

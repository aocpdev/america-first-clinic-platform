import { assignedScope } from "@/lib/orders/access";
import type { CommissionParticipantRole, CommissionStatus, Prisma } from "@prisma/client";

import type { Role } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import type { DashboardDateRange } from "@/lib/dashboard/date-range";

export type CommissionLedgerScope = "admin" | "partner" | "manager" | "group_leader" | "consultant";

export type CommissionLedgerEntry = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  agentName: string;
  agentEmail: string;
  agentRole: "Agent" | "Leader" | "Manager" | "Partner" | "Go Virtual Health";
  participantRole: CommissionParticipantRole;
  participantName: string;
  participantEmail: string;
  participantUserId: string | null;
  amountCents: number;
  grossMarginCents: number;
  agencyFeeCents: number;
  commissionPoolCents: number;
  orderTotalCents: number;
  partnerProfileId: string | null;
  status: CommissionStatus;
  payoutResponsibility: string;
  paidAt: Date | null;
  createdAt: Date;
  partnerBankAccountLast4?: string | null;
  partnerBankRoutingLast4?: string | null;
  partnerBankStatus?: string | null;
  partnerStripeConnectedAccountId?: string | null;
  payoutAccountStatus: string;
  payoutBankAccountLast4: string | null;
  payoutStripeConnectedAccountId: string | null;
  payoutTransfersEnabled: boolean;
};

const commissionSplitInclude = {
  order: {
    include: {
      customer: true,
      consultantProfile: {
        include: { user: { include: { payoutAccount: true } } }
      },
      partnerProfile: {
        include: { user: { include: { payoutAccount: true } } }
      },
      managerProfile: {
        include: { user: { include: { payoutAccount: true } } }
      },
      groupLeaderProfile: {
        include: { user: { include: { payoutAccount: true } } }
      }
    }
  },
  partnerProfile: {
    include: {
      user: { include: { payoutAccount: true } }
    }
  },
  managerProfile: {
    include: { user: { include: { payoutAccount: true } } }
  },
  groupLeaderProfile: {
    include: { user: { include: { payoutAccount: true } } }
  },
  consultantProfile: {
    include: { user: { include: { payoutAccount: true } } }
  }
} satisfies Prisma.CommissionSplitInclude;

type CommissionSplitWithRelations = Prisma.CommissionSplitGetPayload<{
  include: typeof commissionSplitInclude;
}>;

function personName(person?: { firstName?: string | null; lastName?: string | null; email?: string | null } | null) {
  const name = [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim();
  return name || person?.email || "Unassigned";
}

function orderNumber(orderId: string) {
  return `#${orderId.slice(0, 8).toUpperCase()}`;
}

function createdAtFilter(dateRange?: DashboardDateRange): Prisma.DateTimeFilter | undefined {
  if (!dateRange?.from && !dateRange?.to) return undefined;
  return {
    ...(dateRange.from ? { gte: dateRange.from } : {}),
    ...(dateRange.to ? { lte: dateRange.to } : {})
  };
}

function capturedOrderFilter(dateRange?: DashboardDateRange): Prisma.OrderWhereInput {
  return {
    paymentStatus: "CAPTURED",
    ...(createdAtFilter(dateRange) ? { createdAt: createdAtFilter(dateRange) } : {})
  };
}

function participantFor(split: CommissionSplitWithRelations) {
  if (split.participantRole === "PARTNER") {
    return {
      name: split.partnerProfile?.displayName || personName(split.partnerProfile?.user),
      email: split.partnerProfile?.user.email || "",
      userId: split.partnerProfile?.user.id ?? null,
      payoutAccount: split.partnerProfile?.user.payoutAccount ?? null
    };
  }

  if (split.participantRole === "MANAGER") {
    return {
      name: split.managerProfile?.displayName || personName(split.managerProfile?.user),
      email: split.managerProfile?.user.email || "",
      userId: split.managerProfile?.user.id ?? null,
      payoutAccount: split.managerProfile?.user.payoutAccount ?? null
    };
  }

  if (split.participantRole === "GROUP_LEADER") {
    return {
      name: split.groupLeaderProfile?.displayName || personName(split.groupLeaderProfile?.user),
      email: split.groupLeaderProfile?.user.email || "",
      userId: split.groupLeaderProfile?.user.id ?? null,
      payoutAccount: split.groupLeaderProfile?.user.payoutAccount ?? null
    };
  }

  return {
    name: personName(split.consultantProfile?.user),
    email: split.consultantProfile?.user.email || "",
    userId: split.consultantProfile?.user.id ?? null,
    payoutAccount: split.consultantProfile?.user.payoutAccount ?? null
  };
}

function metadataRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function saleOriginatorFor(split: CommissionSplitWithRelations) {
  const metadata = metadataRecord(split.order.referralMetadata);
  const commissionMode = typeof metadata.commissionMode === "string" ? metadata.commissionMode : "";

  if (commissionMode === "PARTNER_DIRECT") {
    return {
      name: split.order.partnerProfile?.displayName || personName(split.order.partnerProfile?.user),
      email: split.order.partnerProfile?.user.email || "",
      role: "Partner" as const
    };
  }

  if (commissionMode === "MANAGER_DIRECT") {
    return {
      name: split.order.managerProfile?.displayName || personName(split.order.managerProfile?.user),
      email: split.order.managerProfile?.user.email || "",
      role: "Manager" as const
    };
  }

  if (commissionMode === "GROUP_LEADER_DIRECT") {
    return {
      name: split.order.groupLeaderProfile?.displayName || personName(split.order.groupLeaderProfile?.user),
      email: split.order.groupLeaderProfile?.user.email || "",
      role: "Leader" as const
    };
  }

  if (commissionMode === "ADMIN_DIRECT") {
    return {
      name: "Go Virtual Health direct sale",
      email: "",
      role: "Go Virtual Health" as const
    };
  }

  return {
    name: personName(split.order.consultantProfile?.user),
    email: split.order.consultantProfile?.user.email || "",
    role: "Agent" as const
  };
}

export function mapCommissionSplit(split: CommissionSplitWithRelations): CommissionLedgerEntry {
  const participant = participantFor(split);
  const agent = saleOriginatorFor(split);

  return {
    id: split.id,
    orderId: split.orderId,
    orderNumber: orderNumber(split.orderId),
    customerName: personName(split.order.customer),
    customerEmail: split.order.customer.email,
    agentName: agent.name,
    agentEmail: agent.email,
    agentRole: agent.role,
    participantRole: split.participantRole,
    participantName: participant.name,
    participantEmail: participant.email,
    participantUserId: participant.userId,
    amountCents: split.amountCents,
    grossMarginCents: split.grossMarginCents,
    agencyFeeCents: split.order.agencyFeeCents,
    commissionPoolCents: split.commissionPoolCents,
    orderTotalCents: split.order.totalCents,
    partnerProfileId: split.partnerProfileId,
    status: split.status,
    payoutResponsibility: split.payoutResponsibility,
    paidAt: split.paidAt,
    createdAt: split.createdAt,
    partnerBankAccountLast4: null,
    partnerBankRoutingLast4: null,
    partnerBankStatus: null,
    partnerStripeConnectedAccountId: null,
    payoutAccountStatus: participant.payoutAccount?.status ?? "NOT_STARTED",
    payoutBankAccountLast4: participant.payoutAccount?.bankAccountLast4 ?? null,
    payoutStripeConnectedAccountId: participant.payoutAccount?.stripeConnectedAccountId ?? null,
    payoutTransfersEnabled: participant.payoutAccount?.transfersEnabled ?? false
  };
}

async function attachPartnerBankSummaries(entries: CommissionLedgerEntry[]) {
  const partnerProfileIds = Array.from(new Set(entries.map((entry) => entry.partnerProfileId).filter(Boolean))) as string[];
  if (!partnerProfileIds.length) return entries;

  try {
    const bankAccounts = await prisma.partnerBankAccount.findMany({
      where: { partnerProfileId: { in: partnerProfileIds } },
      select: {
        partnerProfileId: true,
        accountLast4: true,
        routingLast4: true,
        status: true,
        stripeConnectedAccountId: true
      }
    });
    const byPartner = new Map(bankAccounts.map((account) => [account.partnerProfileId, account]));
    return entries.map((entry) => {
      const account = entry.partnerProfileId ? byPartner.get(entry.partnerProfileId) : null;
      return {
        ...entry,
        partnerBankAccountLast4: account?.accountLast4 ?? null,
        partnerBankRoutingLast4: account?.routingLast4 ?? null,
        partnerBankStatus: account?.status ?? null,
        partnerStripeConnectedAccountId: account?.stripeConnectedAccountId ?? null
      };
    });
  } catch {
    return entries;
  }
}

// Batch the heavy joins but keep all beneficiaries for each order, including
// orders whose splits straddle two batches. Only retain the mapped entries.
async function ledgerEntries(where: Prisma.CommissionSplitWhereInput, admin = false) {
  const entries: CommissionLedgerEntry[] = [];
  let cursor: string | undefined;
  const size = 250;
  for (;;) {
    const rows: CommissionSplitWithRelations[] = await prisma.commissionSplit.findMany({
      where, include: commissionSplitInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: size, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
    });
    for (const row of rows) {
      const entry = mapCommissionSplit(row);
      if (!admin) {
        entry.grossMarginCents = 0;
        entry.agencyFeeCents = 0;
      }
      entries.push(entry);
    }
    if (rows.length < size) return entries;
    cursor = rows[rows.length - 1].id;
  }
}

export async function getAdminCommissionLedger(companyId?: string | null, dateRange?: DashboardDateRange) {
  if (!companyId) return [];
  return attachPartnerBankSummaries(await ledgerEntries({
    companyId,
    order: { ...capturedOrderFilter(dateRange), companyId }
  }, true));
}

export async function getPartnerCommissionLedger(user: {
  id: string;
  role: Role;
  companyId: string | null;
  partnerProfile?: { id: string } | null;
  managerProfile?: { id: string; partnerProfileId: string } | null;
  groupLeaderProfile?: { id: string; partnerProfileId: string; managerProfileId?: string | null } | null;
}, dateRange?: DashboardDateRange) {
  if (!user.companyId || !["PARTNER", "MANAGER", "GROUP_LEADER"].includes(user.role)) return [];
  return attachPartnerBankSummaries(await ledgerEntries({
    companyId: user.companyId, order: { ...capturedOrderFilter(dateRange), ...assignedScope(user) }
  }));
}

export async function getConsultantCommissionLedger(user: {
  id: string;
  companyId: string | null;
  consultantProfile?: { id: string } | null;
}, dateRange?: DashboardDateRange) {
  if (!user.companyId || !user.consultantProfile) return [];
  return ledgerEntries({
    companyId: user.companyId, consultantProfileId: user.consultantProfile.id, participantRole: "CONSULTANT",
    order: { ...capturedOrderFilter(dateRange), ...assignedScope({ ...user, role: "CONSULTANT" }) }
  });
}

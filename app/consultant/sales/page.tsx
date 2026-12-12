import { partnerCatalog, menuProducts } from "@/lib/partners/catalog";
import { SalesBuilderClient } from "@/app/consultant/sales/sales-builder-client";
import { createConsultantOrder } from "@/app/sales/actions";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { Card } from "@/components/ui/card";
import { requireApprovedConsultant } from "@/lib/auth/current-user";
import { consultantNav } from "@/lib/constants/navigation";
import { prisma } from "@/lib/db/prisma";
import { extractProductSalesGuide } from "@/lib/products/catalog";

function customerName(customer: { firstName: string | null; lastName: string | null; email: string }) {
  const name = [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim();
  return name || customer.email;
}

function consultantCommissionPerUnit(
  priceCents: number,
  internalCostCents: number,
  partnerPoolBps: number,
  consultantShareBps: number,
  leaderOverrideBps: number
) {
  const grossMarginCents = Math.max(0, priceCents - internalCostCents);
  const partnerPoolCents = Math.round((grossMarginCents * partnerPoolBps) / 10000);
  return Math.round((partnerPoolCents * Math.max(0, consultantShareBps - leaderOverrideBps)) / 10000);
}

export default async function ConsultantSalesPage({
  searchParams
}: {
  searchParams: Promise<{ created?: string; error?: string }>;
}) {
  const params = await searchParams;
  const user = await requireApprovedConsultant();
  const companyId = user.companyId;
  const consultantProfileId = user.consultantProfile?.id;

  if (!companyId || !consultantProfileId) {
    return (
      <SidebarShell nav={consultantNav} eyebrow="Agent" title="Sales">
        <Card className="p-6">
          <h2 className="text-xl font-semibold text-clinic-ink">Agent setup required</h2>
          <p className="mt-2 text-slate-600">Your account needs an active agent profile before orders can be created.</p>
        </Card>
      </SidebarShell>
    );
  }

  const catalog = await partnerCatalog(prisma, user.companyId!, user.consultantProfile?.partnerProfileId);
  const [consultantProfile, customers, products] = await Promise.all([
    prisma.consultantProfile.findUnique({
      where: { id: consultantProfileId },
      include: { partnerProfile: true, groupLeaderProfile: true }
    }),
    prisma.customer.findMany({
      where: {
        companyId,
        consultantProfileId
      },
      include: {
        addresses: {
          orderBy: [{ isDefault: "desc" }, { lastUsedAt: "desc" }, { createdAt: "desc" }]
        }
      },
      orderBy: [{ lastPurchaseAt: "desc" }, { createdAt: "desc" }],
      take: 80
    }),
    prisma.product.findMany({
      where: {
        companyId,
        active: true
      },
      include: {
        category: true,
        images: {
          orderBy: { sortOrder: "asc" },
          take: 1
        }
      },
      orderBy: [{ category: { name: "asc" } }, { title: "asc" }]
    })
  ]);

  const canCreateOrders = Boolean(user.consultantProfile?.partnerProfileId);

  return (
    <SidebarShell nav={consultantNav} eyebrow="Agent" title="Sales">
      <SalesBuilderClient
        customers={customers.map((customer) => ({
          id: customer.id,
          name: customerName(customer),
          email: customer.email,
          phone: customer.phone,
          lifetimeValueCents: customer.lifetimeValueCents,
          addresses: customer.addresses.map((address) => ({
            id: address.id,
            label: address.label,
            line1: address.line1,
            line2: address.line2,
            city: address.city,
            state: address.state,
            postalCode: address.postalCode,
            country: address.country,
            isDefault: address.isDefault
          }))
        }))}
        products={menuProducts(catalog, products).map((product) => ({
          id: product.id,
          title: product.title,
          description: product.description,
          categoryName: product.category.name,
          priceCents: product.priceCents,
          partnerPriceCents: null,
          estimatedCommissionCents: product.poolCents !== null ? Math.round(product.poolCents * consultantProfile!.commissionBps / 10000) : consultantCommissionPerUnit(
            product.priceCents,
            product.internalCostCents,
            consultantProfile?.partnerProfile?.commissionBps ?? 2500,
            consultantProfile?.commissionBps ?? 5000,
            consultantProfile?.groupLeaderProfile?.consultantOverrideBps ?? 0
          ),
          imageUrl: product.images[0]?.url ?? null,
          imageAlt: product.images[0]?.alt ?? null,
          supportsRecurring: product.supportsRecurring,
          supportsSubscription: product.supportsSubscription,
          salesGuide: extractProductSalesGuide(product.metadata)
        }))}
        privatePricing catalogRevision={catalog?.revision ?? 0}
        canCreateOrders={canCreateOrders}
        createOrderAction={createConsultantOrder}
        setupMessage={canCreateOrders ? undefined : "Commission setup must be completed before this account can create orders."}
        createdOrderId={params.created}
        error={params.error}
      />
    </SidebarShell>
  );
}

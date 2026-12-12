import { assignedScope } from "@/lib/orders/access";
import { CustomerList } from "@/components/customers/customer-list";
import type { RecordFiltersState } from "@/components/filters/record-filters";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { requirePartner } from "@/lib/auth/current-user";
import { groupLeaderNav, partnerNav } from "@/lib/constants/navigation";
import { customerListInclude, mapCustomerRows } from "@/lib/customers/queries";
import { prisma } from "@/lib/db/prisma";

export default async function PartnerCustomersPage({ searchParams }: { searchParams: Promise<RecordFiltersState> }) {
  const filters = await searchParams;
  const user = await requirePartner();
  const isGroupLeader = user.role === "GROUP_LEADER";
  const customers = await prisma.customer.findMany({
    where: assignedScope(user),
    include: { ...customerListInclude, orders: { ...customerListInclude.orders, where: assignedScope(user) } },
    orderBy: { updatedAt: "desc" },
    take: 250
  });

  return (
    <SidebarShell nav={isGroupLeader ? groupLeaderNav : partnerNav} eyebrow={isGroupLeader ? "Group leader" : "Partner"} title="Customers">
      <CustomerList customers={mapCustomerRows(customers, true)} mode="partner" filters={filters} />
    </SidebarShell>
  );
}

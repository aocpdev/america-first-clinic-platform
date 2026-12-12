import { assignedScope } from "@/lib/orders/access";
import { CustomerList } from "@/components/customers/customer-list";
import type { RecordFiltersState } from "@/components/filters/record-filters";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { requireManager } from "@/lib/auth/current-user";
import { managerNav } from "@/lib/constants/navigation";
import { customerListInclude, mapCustomerRows } from "@/lib/customers/queries";
import { prisma } from "@/lib/db/prisma";

export default async function ManagerCustomersPage({ searchParams }: { searchParams: Promise<RecordFiltersState> }) {
  const filters = await searchParams;
  const user = await requireManager();
  const customers = await prisma.customer.findMany({
    where: assignedScope(user),
    include: { ...customerListInclude, orders: { ...customerListInclude.orders, where: assignedScope(user) } },
    orderBy: { updatedAt: "desc" },
    take: 250
  });

  return (
    <SidebarShell nav={managerNav} eyebrow="Manager" title="Customers">
      <CustomerList customers={mapCustomerRows(customers, true)} mode="partner" filters={filters} />
    </SidebarShell>
  );
}

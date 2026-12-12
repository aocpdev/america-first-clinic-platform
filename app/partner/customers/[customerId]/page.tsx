import { assignedScope } from "@/lib/orders/access";
import { notFound } from "next/navigation";
import { CustomerRecord } from "@/components/customers/customer-record";
import { BackNavigator } from "@/components/layout/back-navigator";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { requirePartner } from "@/lib/auth/current-user";
import { groupLeaderNav, partnerNav } from "@/lib/constants/navigation";
import { customerRecordInclude, mapCustomerRecord } from "@/lib/customers/queries";
import { prisma } from "@/lib/db/prisma";

export default async function PartnerCustomerRecordPage({
  params
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  const user = await requirePartner();
  const isGroupLeader = user.role === "GROUP_LEADER";
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, ...assignedScope(user) },
    include: { ...customerRecordInclude, orders: { ...customerRecordInclude.orders, where: assignedScope(user) } }
  });

  if (!customer) notFound();

  return (
    <SidebarShell nav={isGroupLeader ? groupLeaderNav : partnerNav} eyebrow={isGroupLeader ? "Group leader" : "Partner"} title="Customer record">
      <div className="space-y-6">
        <BackNavigator />
        <CustomerRecord customer={mapCustomerRecord(customer, true)} mode="partner" />
      </div>
    </SidebarShell>
  );
}

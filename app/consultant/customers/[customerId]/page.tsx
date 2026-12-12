import { assignedScope } from "@/lib/orders/access";
import { notFound } from "next/navigation";
import { CustomerRecord } from "@/components/customers/customer-record";
import { BackNavigator } from "@/components/layout/back-navigator";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { requireApprovedConsultant } from "@/lib/auth/current-user";
import { consultantNav } from "@/lib/constants/navigation";
import { customerRecordInclude, mapCustomerRecord } from "@/lib/customers/queries";
import { prisma } from "@/lib/db/prisma";

export default async function ConsultantCustomerRecordPage({
  params
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  const user = await requireApprovedConsultant();
  const customer = user.consultantProfile
    ? await prisma.customer.findFirst({
        where: {
          id: customerId,
          ...assignedScope(user)
        },
        include: { ...customerRecordInclude, orders: { ...customerRecordInclude.orders, where: assignedScope(user) } }
      })
    : null;

  if (!customer) notFound();

  return (
    <SidebarShell nav={consultantNav} eyebrow="Agent" title="Customer record">
      <div className="space-y-6">
        <BackNavigator />
        <CustomerRecord customer={mapCustomerRecord(customer, true)} mode="consultant" />
      </div>
    </SidebarShell>
  );
}

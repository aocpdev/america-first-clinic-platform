import { catalogEnabled } from "@/lib/partners/catalog";
import { z } from "zod";
import { assignedScope } from "@/lib/orders/access";
import { notFound } from "next/navigation";
import { BackNavigator } from "@/components/layout/back-navigator";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { OrderDocument } from "@/components/orders/order-document";
import { requirePartner } from "@/lib/auth/current-user";
import { groupLeaderNav, partnerNav } from "@/lib/constants/navigation";
import { prisma } from "@/lib/db/prisma";
import { orderListInclude } from "@/lib/orders/queries";

export default async function PartnerOrderDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ orderId: string }>;
  searchParams?: Promise<{ payment?: string; receipt?: string }>;
}) {
  const { orderId } = await params;
  const query = await searchParams;
  const paymentStatus = query?.payment;
  const receiptStatus = query?.receipt;
  const user = await requirePartner();
  const isGroupLeader = user.role === "GROUP_LEADER";
  const order = await prisma.order.findFirst({
    where: { id: orderId, ...assignedScope(user) },
    include: orderListInclude
  });

  if (!order) notFound();
  const terms = catalogEnabled() && user.role === "PARTNER" && user.companyId && user.partnerProfile
    ? await prisma.partnerOrderTerms.findFirst({ where: { orderId, companyId: user.companyId, partnerProfileId: user.partnerProfile.id },
      select: { snapshot: true } }) : null;
  const summary = z.object({ model: z.literal("WHITE_LABEL"), markupCents: z.number(), partnerFeeCents: z.number(),
    feeBps: z.number(), baseCents: z.number() }).safeParse(terms?.snapshot);

  return (
    <SidebarShell nav={isGroupLeader ? groupLeaderNav : partnerNav} eyebrow={isGroupLeader ? "Group leader" : "Partner"} title="Order document">
      <div className="space-y-6">
        <BackNavigator />
        {paymentStatus === "success" ? (
          <div className="rounded-[24px] border border-emerald-200 bg-emerald-50 px-6 py-5 text-lg font-black text-emerald-900">
            Payment completed. Stripe will confirm the final order status through the webhook.
          </div>
        ) : null}
        {receiptStatus === "sent" ? (
          <div className="rounded-[24px] border border-blue-200 bg-blue-50 px-6 py-5 text-lg font-black text-clinic-navy">
            Receipt resend webhook was queued.
          </div>
        ) : null}
        <OrderDocument order={order} mode={isGroupLeader ? "group_leader" : "partner"} variant="internal" partnerSummary={summary.success ? summary.data : undefined} />
        <OrderDocument order={order} mode={isGroupLeader ? "group_leader" : "partner"} variant="receipt" />
      </div>
    </SidebarShell>
  );
}

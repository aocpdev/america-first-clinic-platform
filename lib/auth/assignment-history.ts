import { prisma } from "@/lib/db/prisma";
import { assignedScope } from "@/lib/orders/access";

type Viewer = Parameters<typeof assignedScope>[0];

// Impersonation grants the target's entire workspace, including their past
// customers. Only allow it if those records are also visible to the actor.
export async function historyWithinScope(actor: Viewer, target: Viewer) {
  if (!actor.companyId || actor.companyId !== target.companyId) return false;
  if (actor.role === "SUPER_ADMIN" || actor.role === "COMPANY_ADMIN") return true;
  const field = actor.role === "PARTNER" ? "partnerProfileId"
    : actor.role === "MANAGER" ? "managerProfileId"
    : actor.role === "GROUP_LEADER" ? "groupLeaderProfileId" : null;
  const scope = assignedScope(actor);
  if (!field || !scope[field]) return false;
  const where = { ...assignedScope(target), OR: [{ [field]: null }, { [field]: { not: scope[field] } }] };
  const [order, customer] = await Promise.all([
    prisma.order.findFirst({ where, select: { id: true } }),
    prisma.customer.findFirst({ where, select: { id: true } })
  ]);
  return !order && !customer;
}

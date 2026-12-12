"use server";

import { requireUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/db/prisma";
import { normalizeDiscountCode } from "@/lib/discounts/calculations";
import { priceSale } from "@/lib/partners/pricing";

export async function previewCoupon(code: string, selectedItems: { productId: string; quantity: number }[]) {
  const user = await requireUser();
  const companyId = user.companyId;
  const partnerProfileId =
    user.role === "PARTNER"
      ? user.partnerProfile?.id
      : user.role === "MANAGER"
        ? user.managerProfile?.partnerProfileId
        : user.role === "GROUP_LEADER"
          ? user.groupLeaderProfile?.partnerProfileId
          : user.role === "CONSULTANT"
            ? user.consultantProfile?.partnerProfileId
            : null;
  if (
    !companyId ||
    !partnerProfileId ||
    !user.isActive ||
    user.status !== "ACTIVE" ||
    typeof code !== "string" ||
    !code.trim() ||
    code.length > 150
  )
    return null;
  try {
    const q = await priceSale(prisma, {
      companyId,
      partnerProfileId,
      selectedItems,
      couponCode: normalizeDiscountCode(code),
    });
    if (!q.discount || !q.appliedDiscount) return null;
    // Return the seller's estimate only. A margin ratio would disclose the
    // internal cost to anyone comparing a quote before and after a coupon.
    const share =
      user.role === "PARTNER"
        ? 10000
        : user.role === "MANAGER"
          ? user.managerProfile?.commissionBps
          : user.role === "GROUP_LEADER"
            ? user.groupLeaderProfile?.commissionBps
            : user.consultantProfile?.commissionBps;
    const partnerRate =
      q.terms?.poolBps ??
      (
        await prisma.partnerProfile.findFirstOrThrow({
          where: { companyId, id: partnerProfileId },
          select: { commissionBps: true },
        })
      ).commissionBps;
    const pool =
      q.terms?.model === "WHITE_LABEL"
        ? q.terms.markupCents - q.terms.partnerFeeCents
        : Math.round((q.appliedDiscount.commissionableMarginCents * partnerRate) / 10000);
    return {
      discount: {
        name: q.discount.name,
        fundingStrategy: q.terms?.model === "WHITE_LABEL" ? "SHARED_POOL" : q.discount.fundingStrategy,
        affectsCommissions: q.discount.affectsCommissions,
      },
      totalCents: q.totalCents,
      discountCents: q.discountCents,
      sharedEstimate: Math.round((pool * (share ?? 0)) / 10000),
    };
  } catch {
    return null;
  }
}

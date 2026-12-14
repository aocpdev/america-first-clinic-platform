import { rxShopProductWhere } from "@/lib/products/rx-telehealth";
import { partnerEconomics } from "./money";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  AGENCY_FEE_BPS,
  calculateDiscountApplication,
  isDiscountActive,
  normalizeDiscountFundingStrategy,
  discountAppliesToLine,
} from "@/lib/discounts/calculations";
import { ensure, menuProducts, partnerCatalog } from "./catalog";

export const basket = z
  .array(
    z.object({
      productId: z.string().uuid(),
      quantity: z.number().int().min(1).max(2147483647),
    }),
  )
  .min(1)
  .refine((rows) => new Set(rows.map((p) => p.productId)).size === rows.length);

export async function priceSale(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    partnerProfileId: string | null;
    selectedItems: z.infer<typeof basket>;
    couponCode: string;
    destination?: { state: string; country: string; revision: number };
  },
) {
  const { companyId, partnerProfileId, couponCode, destination } = input;
  const items = basket.safeParse(input.selectedItems);
  ensure(items.success, "invalid_products");
  const settings = await partnerCatalog(tx, companyId, partnerProfileId);
  ensure(!settings || settings.status === "ACTIVE", "catalog_suspended");
  if (destination) {
    ensure((settings?.revision ?? 0) === destination.revision, "catalog_changed");
    if (settings)
      ensure(
        ["US", "USA", "UNITED STATES"].includes(destination.country.trim().toUpperCase()) &&
          settings.states.includes(destination.state.toUpperCase()),
        "catalog_state",
      );
  }
  const master = await tx.product.findMany({
    where: { ...(destination ? rxShopProductWhere(companyId) : { companyId, active: true }), id: { in: items.data.map((p) => p.productId) } },
    include: { category: true },
  });
  const products = menuProducts(settings, master);
  ensure(products.length === items.data.length, "invalid_products");
  const productMap = new Map(products.map((p) => [p.id, p]));
  const lines = items.data.map((item) => {
    const p = productMap.get(item.productId)!;
    ensure(p.priceCents > 0, "invalid_products");
    return {
      ...item,
      priceCents: p.priceCents,
      internalCostCents: p.internalCostCents,
      baseCents: p.baseCents,
      minimumCents: p.minimumCents,
      floorExtraCents: p.floorExtraCents,
      categoryName: p.category.name,
    };
  });
  const subtotalCents = lines.reduce((sum, p) => sum + p.priceCents * p.quantity, 0);
  ensure(Number.isSafeInteger(subtotalCents) && subtotalCents <= 2147483647, "invalid_products");
  const discount = couponCode
    ? await tx.discount.findUnique({ where: { companyId_code: { companyId, code: couponCode } } })
    : null;
  if (couponCode) {
    ensure(
      discount && isDiscountActive(discount) && (!settings || settings.discountIds.includes(discount.id)),
      "invalid_discount",
    );
    ensure(
      discount.discountType === "PERCENT"
        ? discount.valueBps > 0 && discount.valueBps <= 10000
        : discount.discountType === "AMOUNT" && discount.amountCents > 0,
      "invalid_discount",
    );
    if (settings && discount.categoryNames.length)
      ensure(
        lines.every((p) => discount.categoryNames.includes(p.categoryName)),
        "discount_not_applicable",
      );
  }
  const appliedDiscount = discount ? calculateDiscountApplication(discount, lines) : null;
  const discountCents = appliedDiscount?.discountCents ?? 0;
  if (couponCode) ensure(discountCents > 0, "discount_not_applicable");
  const totalCents = subtotalCents - discountCents;
  ensure(totalCents > 0, "invalid_products");
  const cost = lines.reduce((sum, p) => sum + p.internalCostCents * p.quantity, 0);
  const base = lines.reduce((sum, p) => sum + (p.baseCents ?? 0) * p.quantity, 0);
  const whiteLabel = settings?.model === "WHITE_LABEL";
  if (settings && appliedDiscount) {
    // A proportional allocation cannot spend another line's headroom. Round up
    // per unit for the check only, never round the actual order discount twice.
    for (const line of lines) {
      if (!discountAppliesToLine(appliedDiscount.discount, line)) continue;
      const d = BigInt(discountCents) * BigInt(line.priceCents);
      const eligible = BigInt(appliedDiscount.eligibleSubtotalCents);
      const maxUnitDiscount = Number((d + eligible - BigInt(1)) / eligible);
      ensure(
        line.priceCents - maxUnitDiscount >=
          Math.max(line.internalCostCents + line.floorExtraCents, whiteLabel ? line.minimumCents : 0),
        "discount_not_applicable",
      );
    }
  }
  const feeBps = AGENCY_FEE_BPS;
  const economics = partnerEconomics(totalCents, cost, whiteLabel ? base : null, feeBps, settings?.poolBps ?? 0);
  const agencyFeeCents = economics.fee;
  const discountFundingStrategy = !discount
    ? null
    : whiteLabel
      ? "SHARED_POOL"
      : normalizeDiscountFundingStrategy(discount.fundingStrategy, discount.affectsCommissions);
  const discountMetadata =
    appliedDiscount && discount
      ? {
          discountId: discount.id,
          code: discount.code,
          name: discount.name,
          discountType: discount.discountType,
          discountCents,
          requestedDiscountCents: appliedDiscount.requestedDiscountCents,
          subtotalCents,
          totalCents,
          ownerProtectedProfitCents: appliedDiscount.ownerProtectedProfitCents,
          agencyFeeEstimatedCents: agencyFeeCents,
          commissionableMarginCents: appliedDiscount.commissionableMarginCents,
          eligibleSubtotalCents: appliedDiscount.eligibleSubtotalCents,
          affectsCommissions: discount.affectsCommissions,
          fundingStrategy: discountFundingStrategy,
        }
      : null;
  const terms = settings
    ? {
        partnerProfileId: settings.partnerProfileId,
        revision: settings.revision,
        model: settings.model,
        poolBps: whiteLabel ? 10000 : settings.poolBps!,
        baseCents: whiteLabel ? base : cost,
        partnerFeeCents: economics.partnerFee,
        companyFeeCents: economics.companyFee,
        markupCents: economics.markup,
        lines,
        discount: discountMetadata,
        feeBps,
        agencyFeeCents,
      }
    : null;
  return {
    terms,
    discount,
    appliedDiscount,
    discountMetadata,
    discountFundingStrategy,
    productMap,
    subtotalCents,
    totalCents,
    discountCents,
    feeBps,
    agencyFeeCents,
  };
}
export type SaleTerms = NonNullable<Awaited<ReturnType<typeof priceSale>>["terms"]>;

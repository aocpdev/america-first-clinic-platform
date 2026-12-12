"use server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { resolveStore } from "@/lib/partners/store";
import { priceSale, basket } from "@/lib/partners/pricing";
import { CatalogError } from "@/lib/partners/catalog";
import { normalizeDiscountCode } from "@/lib/discounts/calculations";

const cart = z.object({
  code: z.string().min(1).max(160),
  revision: z.number().int().positive(),
  selectedItems: basket.refine((items) => items.length <= 100 && items.every((i) => i.quantity <= 99)),
  state: z.string().trim().length(2).toUpperCase(),
  couponCode: z.string().max(80).transform(normalizeDiscountCode),
});
export async function reviewCart(input: unknown) {
  try {
    const data = cart.parse(input);
    const ref = await resolveStore(prisma, data.code);
    if (!ref) return { error: "unavailable" } as const;
    const { companyId, partnerProfileId } = ref.owner;
    const { subtotalCents, discountCents, totalCents, terms } = await priceSale(prisma, {
      ...data,
      companyId,
      partnerProfileId,
      destination: { country: "US", state: data.state, revision: data.revision },
    });
    if (!terms) return { error: "unavailable" } as const;
    return { quote: { subtotalCents, discountCents, totalCents } };
  } catch (e) {
    return { error: e instanceof CatalogError ? e.message : "unavailable" } as const;
  }
}

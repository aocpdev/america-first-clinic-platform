import { agencyFeeFromMarginCents } from "@/lib/discounts/calculations";

// Round once on the whole sale. Allocate residual cents to GVH so the two
// components always match the single Stripe transfer, even for small amounts.
export function partnerEconomics(total: number, cost: number, base: number | null, feeBps: number, poolBps: number) {
  const gross = Math.max(0, total - cost);
  const fee = agencyFeeFromMarginCents(gross, feeBps);
  const markup = base === null ? 0 : Math.max(0, total - base);
  const partnerFee = agencyFeeFromMarginCents(markup, feeBps);
  const pool = base === null ? Math.round((gross * poolBps) / 10000) : markup - partnerFee;
  return { gross, fee, partnerFee, companyFee: fee - partnerFee, markup, pool, companyNet: gross - fee - pool };
}

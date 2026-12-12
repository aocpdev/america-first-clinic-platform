import { portalBaseUrl } from "@/lib/urls";

// This rollout deliberately has no production provider branch.
export function consultationMode() {
  const mode = process.env.PORTAL_STORE_QUALIPHY;
  if (process.env.VERCEL_ENV === "production") return null;
  if (
    mode === "demo" &&
    !process.env.VERCEL &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(portalBaseUrl()) &&
    /^postgresql:\/\/[^/]*@127\.0\.0\.1:\d+\/gvh_affiliate_test$/.test(process.env.DATABASE_URL ?? "")
  )
    return "demo";
  const key = process.env.QUALIPHY_TEST_API_KEY?.trim();
  if (
    mode === "test" &&
    process.env.VERCEL_ENV === "preview" &&
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(portalBaseUrl()) &&
    key &&
    key !== process.env.QUALIPHY_API_KEY?.trim()
  )
    return "test";
  return null;
}

export function managedVisit(order: { referralSource: string | null; referralMetadata: unknown }) {
  const data = order.referralMetadata as { store?: { consultation?: boolean } } | null;
  return order.referralSource === "portal_store" && data?.store?.consultation === true;
}
export function allowManualStage(
  order: {
    referralSource: string | null;
    referralMetadata: unknown;
    orderPipelineStage: string;
    paymentStatus: string;
  },
  stage: string,
) {
  if (!managedVisit(order) || stage === "DEFERRED") return true;
  return (
    order.paymentStatus === "CAPTURED" &&
    ["APPROVAL", "PRESCRIPTION_CONFIRMED", "FULFILLMENT"].includes(order.orderPipelineStage) &&
    ["FULFILLMENT", "SHIPPED"].includes(stage)
  );
}

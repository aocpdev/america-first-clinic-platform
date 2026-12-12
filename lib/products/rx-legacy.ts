// Older RX product pages used short names. Match by product, not by the old SKU.
export const legacyRxProducts: Record<string, string> = {
  "b7-spray": "b7-spray",
  "bpc-157": "bpc-157-20mg-30-day-supply",
  "cjc-1295-ipamorelin": "cjc-1295-ipamorelin-injection-0-6mg-1mg-weekly-30-day-supply",
  epithalon: "epithalon-30-day-supply",
  "epithalon-ghk-cu": "epithalon-ghk-cu",
  "female-hair-loss-capsules": "female-hair-loss-capsules-biotin-5mg-minoxidil-1-25mg-30-day-supplies",
  "female-hair-loss-foam":
    "female-hair-loss-foam-minoxidil-ketocanazole-latanoprost-finasteride-ghk-cu-30-day-supplies",
  "ghk-cu-cream": "ghk-cu-1-5-cream",
  "glp-1-spray": "glp-1-spray",
  "glutathione-injections": "glutathione-injections",
  "immunity-plus-spray": "immunity-spray",
  "lights-out-spray": "lights-out-spray",
  "male-hair-loss-capsules": "male-hair-loss-capsules-biotin-minoxidil-finasteride-30-day-supplies",
  "male-hair-loss-foam": "male-hair-loss-foam-finasteride-5mg-minoxidil-50mg-30-day-supplies",
  "menopause-spray": "menopause-spray",
  "methylene-blue-capsules": "methylene-blue-capsules-30",
  "motion-mist-spray": "motion-mist-spray",
  "mots-c": "mots-c-2-5mg-weekly-30-day-supply",
  nad: "nad-50mg-weekly-30-day-supply",
  "nmn-spray": "nmn-spray",
  "nutra-boost-spray": "nutra-boost-spray",
  "semaglutide-dose-1": "semaglutide-dose-1-0-25mg-weekly-30-day-supply",
  "semaglutide-dose-2": "semaglutide-dose-2-0-5mg-weekly-30-day-supply",
  "semaglutide-dose-3": "semaglutide-dose-3-1mg-weekly-30-day-supply",
  "semaglutide-dose-4": "semaglutide-dose-4-1-5mg-weekly-30-day-supply",
  "semaglutide-dose-5": "semaglutide-dose-5-2-5mg-weekly-30-day-supply",
  sermorelin: "sermorelin-30-day-supply",
  tesamorelin: "tesamorelin-30-day-supply",
  "tesamorelin-ipamorelin": "tesamorelin-ipamorelin-30-day-supply",
  "vitamin-d3-k2-spray": "vitamin-d3-k2-spray",
  "urgent-care-visit": "urgent-care-visit",
  "tirzepatide-dose-1": "tirzepatide-dose-1-2-5mg-weekly-30-day-supply",
  "tirzepatide-dose-2": "tirzepatide-dose-2-5mg-weekly-30-day-supply",
  "tirzepatide-dose-3": "tirzepatide-dose-3-7-5mg-weekly-30-day-supply",
  "tirzepatide-dose-4": "tirzepatide-dose-4-10mg-weekly-30-day-supply",
  "tirzepatide-dose-5": "tirzepatide-dose-5-12-5mg-weekly-30-day-supply",
  "tirzepatide-dose-6": "tirzepatide-dose-6-15mg-weekly-30-day-supply",
  "retatrutide-20mg": "retatrutide-20mg-10mg-ml-2ml-vial",
};
export function legacyRxPath(path: string) {
  const key = /^\/product\/([a-z0-9-]+)\.html$/.exec(path)?.[1];
  if (!key || !Object.hasOwn(legacyRxProducts, key)) return null;
  return key === "urgent-care-visit" ? "/telehealth" : "/products/" + legacyRxProducts[key];
}

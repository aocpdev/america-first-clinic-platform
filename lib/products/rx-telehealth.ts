// Clinical services have a separate public journey. Admin records stay unchanged.
export const RX_CLINICAL_CATEGORY = "Clinical Services";
export const isRxClinicalService = (category: string) => category === RX_CLINICAL_CATEGORY;
export const rxShopCategoryWhere = { name: { not: RX_CLINICAL_CATEGORY } };
// Clinical links can still redirect to Telehealth. Only merchandise is purchasable.
export function rxPublishedWhere(companyId: string) {
  return { companyId, active: true, rxVisible: true };
}
export function rxShopProductWhere(companyId: string) {
  return { ...rxPublishedWhere(companyId), category: { companyId, ...rxShopCategoryWhere } };
}
export function rxCategoryWithProducts(companyId: string) {
  return { companyId, ...rxShopCategoryWhere, products: { some: rxPublishedWhere(companyId) } };
}

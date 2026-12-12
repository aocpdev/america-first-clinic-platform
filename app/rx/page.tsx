import { StoreHome } from "./store-home";
import { redirect } from "next/navigation";
import { readCatalog } from "@/lib/products/catalog-reader";
import { requireRxCompany, rxBasePath, rxProductSelect } from "@/lib/products/rx-catalog";
import { orderRxCategories } from "@/lib/products/rx-category-order";
import { legacyHomeCatalogDestination } from "@/lib/products/rx-catalog-navigation";
import { weightLossCatalogWhere } from "@/lib/products/rx-weight-loss";
import { shopReferralLanding } from "@/lib/referrals/rx-browsing-referral";
import { rxShopCategoryWhere } from "@/lib/products/rx-telehealth";

export const metadata = { robots:{index:true,follow:true}, alternates:{canonical:"https://rx.govirtualhealth.com/"} };
export default async function RxHome({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; page?: string; ref?: string | string[] }> }) {
  const company = await requireRxCompany();
  const [params, base] = await Promise.all([searchParams, rxBasePath()]);
  const landing = process.env.RX_REFERRALS_ENABLED === "true" && shopReferralLanding(params.ref, base);
  if (landing) redirect(landing);
  const catalogDestination = legacyHomeCatalogDestination(params, base);
  if (catalogDestination) redirect(catalogDestination);
  const { categories, featured } = await readCatalog(company.id, async (db, companyId) => {
    const categories = orderRxCategories(await db.productCategory.findMany({
      where: { companyId, ...rxShopCategoryWhere, products: { some: { companyId, active: true } } },
      select: { id: true, name: true, _count: { select: { products: { where: { active: true, companyId } } } } },
      orderBy: { name: "asc" }
    }));
    const featured = await db.product.findFirst({
      where: { ...weightLossCatalogWhere(companyId), title: { startsWith: "Tirzepatide", mode: "insensitive" } },
      select: rxProductSelect, orderBy: [{ title: "asc" }, { id: "asc" }]
    });
    return { categories, featured };
  });
  return <StoreHome base={base} categories={categories} featured={featured} />;
}

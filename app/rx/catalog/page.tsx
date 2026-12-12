import { StoreCatalog } from "../store-catalog";
import { AddToCart } from "../cart/add-to-cart";
import { rxShopCategoryWhere, rxShopProductWhere } from "@/lib/products/rx-telehealth";
import type { Metadata } from "next";
import { readCatalog } from "@/lib/products/catalog-reader";
import { requireRxCompany, rxBasePath, rxProductSelect } from "@/lib/products/rx-catalog";
import { rxPageNumber } from "@/lib/products/rx-routing";
import { orderRxCategories } from "@/lib/products/rx-category-order";
import { redirect } from "next/navigation";
import { legacyAffiliateLanding } from "@/lib/referrals/rx-browsing-referral";

export const metadata: Metadata = { robots:{index:true,follow:true}, title: "Catalog", description: "Explore the Go Virtual Health collection. Browse categories, product details and current pricing.", alternates: { canonical: "https://rx.govirtualhealth.com/catalog" } };

export default async function RxCatalog({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; page?: string; ref?: string | string[] }> }) {
  const company = await requireRxCompany();
  const [params, base] = await Promise.all([searchParams, rxBasePath()]);
  const landing = process.env.RX_REFERRALS_ENABLED === "true" && legacyAffiliateLanding(params.ref, base);
  if (landing) redirect(landing);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const { categories, categoryId, total, pages, page, products } = await readCatalog(company.id, async (db, companyId) => {
  const categories = orderRxCategories(await db.productCategory.findMany({ where: { companyId, ...rxShopCategoryWhere, products: { some: { companyId, active: true } } },
      select: { id: true, name: true, _count: { select: { products: { where: { active: true, companyId } } } } }, orderBy: { name: "asc" } }));
  const categoryId = categories.find(category => category.id === params.category)?.id;
  const where = { ...rxShopProductWhere(companyId), ...(categoryId ? { categoryId } : {}),
    ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}) };
  const total = await db.product.count({ where });
  const pages = Math.max(1, Math.ceil(total / 12));
  const page = rxPageNumber(params.page, pages);
  const products = await db.product.findMany({ where, select: rxProductSelect,
    orderBy: [{ title: "asc" }, { id: "asc" }], take: 12, skip: (page - 1) * 12 });
  return { categories, categoryId, total, pages, page, products };
  });
  return <StoreCatalog {...{ base, q, categories, categoryId, products, total, page, pages }}
    renderCart={product => <AddToCart productId={product.id} title={product.title} />} />;
}

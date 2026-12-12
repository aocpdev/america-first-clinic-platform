import type { Metadata } from "next";
import { StoreFooter } from "./store-footer";
import { requireRxCompany, rxBasePath } from "@/lib/products/rx-catalog";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db/prisma";
import { approvedBrowsingAffiliate, RX_REFERRAL_COOKIE } from "@/lib/referrals/rx-browsing-referral";
import { StoreNavigation } from "./store-navigation";
import { readCatalog } from "@/lib/products/catalog-reader";
import { orderRxCategories } from "@/lib/products/rx-category-order";
import { readRxCart } from "@/lib/orders/rx-cart-session";
import { rxShopCategoryWhere } from "@/lib/products/rx-telehealth";
import "./rx-store.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { default: "RX · Go Virtual Health", template: "%s · Go Virtual Health RX" },
  description: "Explore the Go Virtual Health product catalog.", robots: { index: false, follow: true } };

export default async function RxLayout({ children }: { children: React.ReactNode }) {
  const company = await requireRxCompany();
  const base = await rxBasePath();
  const cart = await readRxCart(company.id);
  const categories = await readCatalog(company.id, (db, companyId) => db.productCategory.findMany({
    where: { companyId, ...rxShopCategoryWhere, products: { some: { companyId, active: true } } },
    select: { id: true, name: true }, orderBy: { name: "asc" }
  }));
  const affiliate = process.env.RX_REFERRALS_ENABLED === "true"
    ? await approvedBrowsingAffiliate(prisma, company.id, (await cookies()).get(RX_REFERRAL_COOKIE)?.value) : null;
  return <div className="rx-store min-h-screen bg-white text-clinic-ink">
    <a href="#rx-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-4">Skip to content</a>
    <StoreNavigation base={base} categories={orderRxCategories(categories)} cartCount={cart.items.reduce((sum, item) => sum + item.quantity, 0)} />
    {affiliate && <div className="border-b border-blue-100 bg-blue-50 px-4 py-3 text-center text-xs text-blue-950">Referred by {affiliate.displayName} · Referral saved for this browser.</div>}
    <main id="rx-main">{children}</main>
    <StoreFooter base={base} />
  </div>;
}

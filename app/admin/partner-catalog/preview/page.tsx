import { isWeightLossCategory } from "@/lib/products/rx-weight-loss";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/current-user";
import { prisma } from "@/lib/db/prisma";
import { US_STATE_OPTIONS } from "@/lib/locations/us-states";
import { GVH_LOGO_SRC } from "@/lib/brand";
import { publicStore, storesEnabled, type Store } from "@/lib/partners/store";
import { rxShopProductWhere } from "@/lib/products/rx-telehealth";
import { Shop } from "@/components/partner-preview/shop";
import { StoreLink } from "@/components/commissions/store-link";
export const metadata = { title: "Shop evaluation", robots: { index: false, follow: false } };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ partner?: string; lang?: string }>;
}) {
  const user = await requireRole("COMPANY_ADMIN");
  const companyId = user.companyId;
  if (process.env.RX_STOREFRONT_ENABLED !== "true" || !companyId || user.status !== "ACTIVE" || !user.isActive) notFound();
  const { partner, lang } = await searchParams;
  let store: Store;
  if (partner) {
    if(!storesEnabled())notFound();
    if (typeof partner !== "string" || !/^[a-f0-9-]{36}$/.test(partner)) notFound();
    const setting = await prisma.partnerSettings.findFirst({
      where: { companyId, partnerProfileId: partner, status: "ACTIVE", partner: { companyId } },
      select: { slug: true },
    });
    if (!setting) notFound();
    const selected = await publicStore("@" + setting.slug, { partnerProfileId: partner, companyId });
    if (!selected) notFound();
    store = selected;
  } else {
    const products = await prisma.product.findMany({
      where: {
        ...rxShopProductWhere(companyId),
        category: { companyId, name: { not: "Clinical Services" } },
      },
      select: {
        id: true,
        title: true,
        description: true,
        priceCents: true,
        category: { select: { name: true } },
        images: { select: { url: true }, orderBy: { sortOrder: "asc" }, take: 1 },
      },
      orderBy: { title: "asc" },
    });
    store = {
      code: "overview",
      brand: "Go Virtual Health",
      name: null,
      custom: false,
      logo: GVH_LOGO_SRC,
      primary: null,
      surface: null,
      accent: null,
      support: "support@govirtualhealth.com",
      revision: 0,
      states: US_STATE_OPTIONS.map((o) => o.value),
      languages: ["en", "es"],
      language: "en",
      items: products
        .map((p) => ({
          id: p.id,
          title: p.title,
          description: p.description,
          category: p.category.name,
          image: p.images[0]?.url ?? null,
          price: p.priceCents,
        }))
        .sort((a, b) => Number(isWeightLossCategory(b.category)) - Number(isWeightLossCategory(a.category))),
    };
  }
  if (lang && store.languages.includes(lang)) store.language = lang;
  const es = store.language === "es";
  return (
    <div data-clarity-mask="true">
      <div className="flex flex-wrap justify-between gap-3 bg-amber-50 px-5 py-3 text-sm text-amber-950">
        <a className="underline" href={storesEnabled()?"/admin/partner-catalog" + (partner ? "?partner=" + partner : ""):"/admin/dashboard"}>
          ← {storesEnabled()?"Partner pricing":"Dashboard"}
        </a>
        <strong>
          {es
            ? "Evaluación interna · Sin cobros, órdenes ni consultas reales"
            : "Internal preview · No charges, orders or real consultations"}
        </strong>
      </div>
      <Shop store={store} internal />
      {partner && process.env.RX_LINKS_READY === "true" && (
        <StoreLink brand={store.brand} url={"https://rx.govirtualhealth.com/store/" + store.code.slice(1)} />
      )}
    </div>
  );
}

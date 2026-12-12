import { notFound } from "next/navigation";
import { requirePartner } from "@/lib/auth/current-user";
import { myBrand } from "@/lib/partners/store-brand";
import { menuProducts, partnerCatalog } from "@/lib/partners/catalog";
import { publicStore } from "@/lib/partners/store";
import { prisma } from "@/lib/db/prisma";
import { Shop } from "@/components/partner-preview/shop";
import { Retail } from "./retail";
export default async function Page() {
  const user = await requirePartner();
  const s = await myBrand(user.id);
  if (!s || user.companyId !== s.companyId) notFound();
  const store = await publicStore("@" + s.slug, s);
  const settings = await partnerCatalog(prisma, s.companyId, s.partnerProfileId);
  if (!store || !settings || settings.revision !== store.revision || settings.model !== "WHITE_LABEL")
    notFound();
  const products = await prisma.product.findMany({
    where: { companyId: s.companyId, id: { in: store.items.map((p) => p.id) } },
    select: {
      id: true,
      companyId: true,
      active: true,
      title: true,
      priceCents: true,
      internalCostCents: true,
    },
  });
  return (
    <div data-clarity-mask="true">
      <div className="flex flex-wrap justify-between gap-3 bg-amber-50 p-4 text-sm">
        <a href="/partner/branding">← Branding</a>
        <strong>Private preview · No charges or orders</strong>
        <a href="#pricing">Edit prices ↓</a>
      </div>
      <Shop store={store} internal />
      <section id="pricing" className="mx-auto max-w-4xl px-5 py-12">
        <h2 className="text-2xl font-semibold">Preview prices</h2>
        <p className="my-4">
          Saved prices apply to this shop preview only. Current sales and payouts stay unchanged.
        </p>
        {menuProducts(settings, products).map((p) => (
          <Retail
            key={p.id + ":" + settings.revision}
            id={p.id}
            title={p.title}
            base={p.baseCents!}
            minimum={p.minimumCents}
            retail={p.priceCents}
            revision={settings.revision}
          />
        ))}
      </section>
    </div>
  );
}

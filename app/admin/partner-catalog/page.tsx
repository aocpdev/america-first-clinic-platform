import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/current-user";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { adminNav } from "@/lib/constants/navigation";
import { prisma } from "@/lib/db/prisma";
import { catalogEnabled, type CatalogInput } from "@/lib/partners/catalog";
import { AGENCY_FEE_BPS } from "@/lib/discounts/calculations";
import { CatalogEditor } from "./editor";
import { updateCatalog } from "./actions";

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ partner?: string }> }) {
  const user = await requireRole("COMPANY_ADMIN");
  const companyId = user.companyId;
  if (!catalogEnabled() || !companyId || !user.isActive || user.status !== "ACTIVE") notFound();
  const { partner } = await searchParams;
  const partners = await prisma.partnerProfile.findMany({
    where: { companyId, user: { companyId, role: "PARTNER" } },
    select: { id: true, companyName: true, displayName: true, catalogSettings: { select: { status: true } } },
    orderBy: [{ companyName: "asc" }, { displayName: "asc" }],
  });
  const selected = partners.find((p) => p.id === partner);
  if (partner && !selected) notFound();
  return (
    <SidebarShell nav={adminNav} eyebrow="Go Virtual Health" title="Partner pricing">
      <aside className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950" data-clarity-mask="true">
        <p><strong>Internal evaluation.</strong> Settings are saved. Active catalogs can be viewed on RX once connected. Current sales, orders and payouts stay unchanged.</p>
        <Link className="font-semibold underline" href={"/admin/partner-catalog/preview" + (selected?.catalogSettings?.status === "ACTIVE" ? "?partner=" + selected.id : "")}>
          {selected?.catalogSettings?.status === "ACTIVE" ? "Preview partner shop" : "Preview main shop"} →
        </Link>
      </aside>
      <div data-clarity-mask="true">
      {!selected ? (
        <section className="rounded-3xl border border-border bg-white p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-semibold text-clinic-ink">Partner catalogs</h2>
              <p className="mt-1 text-sm text-slate-600">
                Select a partner to set prices, products and shipping destinations.
              </p>
            </div>
            <Link href="/admin/consultants" className="text-sm font-semibold text-clinic-navy">
              Manage partners →
            </Link>
          </div>
          {partners.map((p) => (
            <Link
              key={p.id}
              href={"?partner=" + p.id}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-5 hover:bg-clinic-mist"
            >
              <span className="font-semibold text-clinic-ink">
                {p.companyName || p.displayName}
                <span className="block text-sm font-normal text-slate-500">{p.displayName}</span>
              </span>
              <span className="text-sm font-semibold text-clinic-navy">
                {p.catalogSettings?.status || "Standard catalog"} →
              </span>
            </Link>
          ))}
          {!partners.length && <p className="text-sm">Create a partner to get started.</p>}
        </section>
      ) : (
        <EditorData companyId={companyId} partner={selected} />
      )}
    </div></SidebarShell>
  );
}

async function EditorData({
  companyId,
  partner,
}: {
  companyId: string;
  partner: { id: string; companyName: string | null; displayName: string };
}) {
  const [saved, products, codes] = await Promise.all([
    prisma.partnerSettings.findFirst({
      where: { companyId, partnerProfileId: partner.id },
      include: { products: true },
    }),
    prisma.product.findMany({
      where: { companyId },
      orderBy: { title: "asc" },
      select: { id: true, title: true, sku: true, priceCents: true, internalCostCents: true, active: true },
    }),
    prisma.discount.findMany({
      where: { companyId },
      select: { id: true, code: true, active: true },
      orderBy: { code: "asc" },
    }),
  ]);
  const rows = new Map(saved?.products.map((p) => [p.productId, p]));
  const name = partner.companyName || partner.displayName;
  const initial = {
    partnerProfileId: partner.id,
    revision: saved?.revision ?? 0,
    brandName: saved?.brandName ?? name,
    slug: saved?.slug ?? "",
    status: saved?.status ?? "DRAFT",
    model: saved?.model ?? "COMMISSION",
    poolBps: saved?.poolBps ?? null,
    accent: saved?.accent || "#0B3865",
    partnerType: saved?.partnerType ?? "",
    personLabel: saved?.personLabel ?? "",
    support: saved?.support ?? "",
    defaultLanguage: saved?.defaultLanguage ?? "en",
    languages: saved?.languages ?? ["en"],
    states: saved?.states ?? [],
    discountIds: saved?.discountIds ?? [],
    products: products.map((product) => {
      const row = rows.get(product.id);
      return {
        productId: product.id,
        active: row?.active ?? false,
        priceCents: row?.priceCents ?? null,
        baseCents: row?.baseCents ?? null,
        floorExtraCents: row?.floorExtraCents ?? 0,
      };
    }),
  } as CatalogInput;
  return (
    <CatalogEditor
      key={partner.id + ":" + initial.revision}
      initial={initial}
      name={name}
      products={products.map((p) => ({ ...p, retail: rows.get(p.id)?.partnerRetailCents ?? null }))}
      codes={codes}
      feeBps={AGENCY_FEE_BPS}
      save={updateCatalog}
    />
  );
}

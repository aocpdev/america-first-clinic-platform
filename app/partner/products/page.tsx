import {storefrontUrl} from "@/lib/partners/store-brand";
import {shareLink} from "@/lib/partners/store";
import {StoreLink} from "@/components/commissions/store-link";
import { partnerCatalog, menuProducts } from "@/lib/partners/catalog";
import { assignedScope } from "@/lib/orders/access";
import { PartnerProductsClient } from "@/app/partner/products/partner-products-client";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { Card } from "@/components/ui/card";
import { requirePartner } from "@/lib/auth/current-user";
import { groupLeaderNav, partnerNav } from "@/lib/constants/navigation";
import { prisma } from "@/lib/db/prisma";
import { extractProductSalesGuide } from "@/lib/products/catalog";

export default async function PartnerProductsPage() {
  const user = await requirePartner();
  const isGroupLeader = user.role === "GROUP_LEADER";
  const nav = isGroupLeader ? groupLeaderNav : partnerNav;
  const companyId = user.companyId;

  if (!companyId) {
    return (
      <SidebarShell nav={nav} eyebrow={isGroupLeader ? "Group leader" : "Partner"} title="Products">
        <Card className="p-6">
          <h2 className="text-xl font-semibold text-clinic-ink">Company setup required</h2>
          <p className="mt-2 text-slate-600">This partner account needs to be linked to a company before product visibility is available.</p>
        </Card>
      </SidebarShell>
    );
  }

  const partnerProfile = await prisma.partnerProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, displayName: true }
  });
  const groupLeaderProfile = await prisma.groupLeaderProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, partnerProfileId: true, displayName: true }
  });

  if (user.role === "PARTNER" && !partnerProfile) {
    return (
      <SidebarShell nav={nav} eyebrow="Partner" title="Products">
        <Card className="p-6">
          <h2 className="text-xl font-semibold text-clinic-ink">Partner profile not configured</h2>
          <p className="mt-2 text-slate-600">An owner must create and assign your partner profile before sales visibility is available.</p>
        </Card>
      </SidebarShell>
    );
  }

  if (isGroupLeader && !groupLeaderProfile) {
    return (
      <SidebarShell nav={nav} eyebrow="Group leader" title="Products">
        <Card className="p-6">
          <h2 className="text-xl font-semibold text-clinic-ink">Leader profile not configured</h2>
          <p className="mt-2 text-slate-600">An owner or partner must assign your leader profile before sales visibility is available.</p>
        </Card>
      </SidebarShell>
    );
  }

  const catalog = await partnerCatalog(prisma, user.companyId!, isGroupLeader ? groupLeaderProfile?.partnerProfileId : partnerProfile?.id);
  const [products, salesByProduct] = await Promise.all([
    prisma.product.findMany({
      where: { companyId },
      include: {
        category: true,
        images: {
          orderBy: { sortOrder: "asc" },
          take: 1
        }
      },
      orderBy: [{ active: "desc" }, { title: "asc" }]
    }),
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: {
        product: { companyId },
        order: assignedScope(user)
      },
      _sum: {
        quantity: true,
        totalCents: true
      }
    })
  ]);

  const salesMap = new Map(salesByProduct.map((row) => [row.productId, row]));
  const revenueCents = salesByProduct.reduce((sum, row) => sum + (row._sum.totalCents ?? 0), 0);
  const unitsSold = salesByProduct.reduce((sum, row) => sum + (row._sum.quantity ?? 0), 0);
  const productViews = menuProducts(catalog, products).map((product) => {
    const sales = salesMap.get(product.id);

    return {
      id: product.id,
      title: product.title,
      description: product.description,
      sku: product.sku,
      categoryName: product.category.name,
      priceCents: product.priceCents,
      partnerPriceCents: user.role === "PARTNER" ? product.baseCents : null,
      pricing: user.role === "PARTNER" && catalog?.model === "WHITE_LABEL"
        ? { revision: catalog.revision, minimum: product.minimumCents, feeBps: catalog.feeBps } : undefined,
      active: product.active,
      supportsSubscription: product.supportsSubscription,
      supportsRecurring: product.supportsRecurring,
      image: product.images[0]
        ? {
            url: product.images[0].url,
            alt: product.images[0].alt
          }
        : null,
      attributedRevenueCents: sales?._sum.totalCents ?? 0,
      attributedUnitsSold: sales?._sum.quantity ?? 0,
      salesGuide: extractProductSalesGuide(product.metadata)
    };
  });

  const shop=user.role==="PARTNER"&&catalog?await storefrontUrl(prisma,catalog.partnerProfileId,"@"+catalog.slug):null;
  const link=await shareLink(user.id,companyId);
  return (
    <SidebarShell nav={nav} eyebrow={isGroupLeader ? "Group leader" : "Partner"} title="Products">
      {link && shop && <a href={shop} className="mb-3 inline-flex break-all font-semibold text-clinic-navy">Open branded shop · {shop} ↗</a>}
      {link && <StoreLink {...link}/>}
      <PartnerProductsClient products={productViews} revenueCents={revenueCents} unitsSold={unitsSold} />
    </SidebarShell>
  );
}

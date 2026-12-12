import { requireRxCompany } from "@/lib/products/rx-catalog";
import { prisma } from "@/lib/db/prisma";
import { rxShopProductWhere } from "@/lib/products/rx-telehealth";
export const dynamic = "force-dynamic";
export async function GET() {
  const company = await requireRxCompany();
  const items = await prisma.product.findMany({
    where: rxShopProductWhere(company.id),
    select: { slug: true },
  });
  const paths = [
    "/",
    "/catalog",
    "/weight-loss",
    "/telehealth",
    ...items.map((item) => "/products/" + encodeURIComponent(item.slug)),
  ];
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      paths.map((path) => "<url><loc>https://rx.govirtualhealth.com" + path + "</loc></url>").join("") +
      "</urlset>",
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}

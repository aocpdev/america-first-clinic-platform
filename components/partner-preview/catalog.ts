import type { Store } from "@/lib/partners/store";
import { orderRxCategories } from "@/lib/products/rx-category-order";
import { rxPageNumber } from "@/lib/products/rx-routing";
import { isWeightLossCategory } from "@/lib/products/rx-weight-loss";

// Derive every link, price and count from the already scoped, customer-facing list.
export function previewCatalog(items: Store["items"], query: string) {
  const counts = new Map<string, number>();
  for (const p of items) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const categories = orderRxCategories(
    [...counts]
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([name, products]) => ({ id: name, name, _count: { products } })),
  );
  const params = new URLSearchParams(query);
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  const categoryId = categories.find((c) => c.id === params.get("category"))?.id;
  const products = items
    .map((p) => ({
      id: p.id,
      slug: p.id,
      title: p.title,
      priceCents: p.price,
      description: p.description,
      category: { name: p.category },
      images: p.image ? [{ url: p.image, alt: null }] : [],
    }))
    .sort((a, b) => a.title.localeCompare(b.title, "en") || a.id.localeCompare(b.id));
  const featured =
    products.find((p) => isWeightLossCategory(p.category.name) && /^Tirzepatide/i.test(p.title)) ?? null;
  const matches = products.filter(
    (p) => (!categoryId || p.category.name === categoryId) && p.title.toLowerCase().includes(q.toLowerCase()),
  );
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / 12));
  const page = rxPageNumber(params.get("page"), pages);
  return {
    featured,
    categories,
    catalog: {
      categories,
      categoryId,
      q,
      total,
      page,
      pages,
      products: matches.slice((page - 1) * 12, page * 12),
    },
  };
}

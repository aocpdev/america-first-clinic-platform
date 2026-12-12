import Link from "next/link";
import { formatCurrency } from "@/lib/products/catalog";
import { RxProductImage } from "./product-image";
import { CatalogPagination } from "./catalog-pagination";

type Product = {
  id: string;
  slug: string;
  title: string;
  priceCents: number;
  description: string | null;
  category: { name: string };
  images: { url: string; alt: string | null }[];
};

type CatalogProps = {
  base: string;
  q: string;
  categoryId?: string;
  total: number;
  page: number;
  pages: number;
  categories: { id: string; name: string }[];
  products: Product[];
  renderCart: (product: Product) => React.ReactNode;
  onSearch?: React.FormEventHandler<HTMLFormElement>;
  es?: boolean;
  brand?: string;
};

export function StoreCatalog({
  base,
  q,
  categories,
  categoryId,
  products,
  total,
  page,
  pages,
  renderCart,
  onSearch,
  es = false,
  brand = "Go Virtual Health",
}: CatalogProps) {
  const pageUrl = (value: number) =>
    `${base}/catalog?${new URLSearchParams({ q, category: categoryId || "", page: String(value) })}#catalog`;
  return (
    <>
      <section
        id="catalog"
        className="rx-home-catalog rx-dedicated-catalog mx-auto max-w-6xl scroll-mt-6 px-4 py-10 sm:px-6 sm:py-14"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="rx-home-eyebrow">{es ? "Explora los productos" : "Explore the collection"}</p>
            <h1 className="rx-catalog-title">{es ? "La colección" : "The catalog."}</h1>
            <p className="rx-catalog-intro">
              {es
                ? "Explora las opciones y elige tu próximo paso."
                : "Find your focus. Explore the details. Choose your next step."}
            </p>
          </div>
          <p className="text-sm text-slate-500">
            {total}{" "}
            {es
              ? total === 1
                ? "producto disponible"
                : "productos disponibles"
              : total === 1
                ? "product available"
                : "products available"}
          </p>
        </div>
        <form
          onSubmit={onSearch}
          key={`${q}:${categoryId ?? ""}`}
          action={onSearch ? undefined : `${base}/catalog#catalog`}
          role="search"
          className="mt-7 flex flex-col gap-3 sm:flex-row"
        >
          <label className="flex-1">
            <span className="sr-only">{es ? "Buscar productos" : "Search products"}</span>
            <input
              name="q"
              defaultValue={q}
              placeholder={es ? "Buscar productos" : "Search products"}
              maxLength={100}
              className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinic-navy"
            />
          </label>
          <label>
            <span className="sr-only">{es ? "Categoría" : "Category"}</span>
            <select
              name="category"
              defaultValue={categoryId || ""}
              className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm"
            >
              <option value="">{es ? "Todas las categorías" : "All categories"}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <button className="min-h-12 rounded-xl bg-clinic-navy px-6 text-sm font-semibold text-white">
            {es ? "Buscar" : "Search"}
          </button>
        </form>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <article
              key={product.id}
              className="rx-product flex min-w-0 flex-col overflow-hidden rounded-3xl border border-slate-100 bg-white"
            >
              <Link
                href={`${base}/products/${encodeURIComponent(product.slug)}`}
                aria-label={`${es ? "Ver" : "View"} ${product.title}`}
              >
                <RxProductImage
                  src={product.images[0]?.url}
                  alt={product.images[0]?.alt}
                  title={product.title}
                />
              </Link>
              <div className="flex flex-1 flex-col p-5">
                <p className="text-xs font-medium text-clinic-blue">{product.category.name}</p>
                <h3 className="mt-2 break-words text-lg font-semibold leading-6 text-clinic-navy">
                  {product.title}
                </h3>
                <p className="mt-3 line-clamp-2 flex-1 text-sm leading-6 text-slate-500">
                  {product.description}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xl font-semibold text-clinic-navy">
                    {formatCurrency(product.priceCents)}
                  </p>
                  <Link
                    href={`${base}/products/${encodeURIComponent(product.slug)}`}
                    className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 text-sm font-semibold text-clinic-navy"
                  >
                    {es ? "Ver detalles" : "View details"}
                  </Link>
                </div>
                {renderCart(product)}
              </div>
            </article>
          ))}
        </div>
        {!products.length && (
          <div className="mt-8 rounded-2xl border border-slate-100 bg-clinic-mist p-8 text-center">
            <h3 className="font-semibold text-clinic-navy">
              {q || categoryId
                ? es
                  ? "Sin resultados"
                  : "No matching products"
                : es
                  ? "Estamos preparando el catálogo"
                  : "Our catalog is being prepared"}
            </h3>
            <p className="mt-3 text-sm text-slate-500">
              {q || categoryId
                ? es
                  ? "Prueba otra búsqueda."
                  : "Try another search or explore all categories."
                : es
                  ? "Los productos disponibles aparecerán aquí."
                  : `Available products will appear here when published by ${brand}.`}
            </p>
            {(q || categoryId) && (
              <Link
                href={`${base}/catalog#catalog`}
                className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-clinic-blue"
              >
                {es ? "Quitar filtros" : "Clear filters"}
              </Link>
            )}
          </div>
        )}
        <CatalogPagination page={page} pages={pages} pageUrl={pageUrl} />
      </section>
    </>
  );
}

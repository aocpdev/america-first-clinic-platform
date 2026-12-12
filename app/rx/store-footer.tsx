import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function StoreFooter({
  base,
  brand = "Go Virtual Health",
  support,
  es = false,
}: {
  base: string;
  brand?: string;
  support?: string | null;
  es?: boolean;
}) {
  const legal = base === "#" ? "" : base;
  return (
    <footer className="mt-16 border-t border-slate-100 bg-clinic-mist">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6">
        <div>
          <p className="text-lg font-semibold text-clinic-navy">
            {brand}
            {brand === "Go Virtual Health" && " RX"}
          </p>
          <p className="mt-3 max-w-sm text-sm leading-6 text-slate-500">
            {es
              ? "Una forma más sencilla de explorar tu bienestar."
              : "A simpler place to explore your next step in wellness."}
          </p>
          <p className="mt-4 text-xs leading-5 text-slate-400">
            {es ? "Disponibilidad y precios a cargo de" : "Product availability and pricing are managed by"}{" "}
            {brand}.
          </p>
          {support && <p className="mt-2 text-sm">{support}</p>}
        </div>
        <nav
          aria-label="Store information"
          className="flex flex-wrap items-start gap-x-6 gap-y-2 text-sm text-clinic-navy sm:justify-end"
        >
          <Link className="inline-flex min-h-11 items-center" href={`${base}/catalog#catalog`}>
            {es ? "Ver productos" : "Shop all"}
          </Link>
          <Link className="inline-flex min-h-11 items-center gap-1" href={`${base}/login`}>
            {es ? "Mi cuenta" : "Customer account"}
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </Link>
          <a className="inline-flex min-h-11 items-center" href={`${legal}/terms-of-service`}>
            {es ? "Términos" : "Terms"}
          </a>
          <a className="inline-flex min-h-11 items-center" href={`${legal}/privacy-policy`}>
            {es ? "Privacidad" : "Privacy"}
          </a>
        </nav>
      </div>
    </footer>
  );
}

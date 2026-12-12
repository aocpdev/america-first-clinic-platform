"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Check, Search } from "lucide-react";
import type { CatalogInput } from "@/lib/partners/catalog";
import { partnerEconomics } from "@/lib/partners/money";
import { US_STATE_OPTIONS } from "@/lib/locations/us-states";
import { formatCurrency as usd } from "@/lib/products/catalog";

type Props = {
  initial: CatalogInput;
  name: string;
  feeBps: number;
  products: {
    id: string;
    title: string;
    sku: string;
    priceCents: number;
    internalCostCents: number;
    active: boolean;
    retail: number | null;
  }[];
  codes: { id: string; code: string; active: boolean }[];
  save: (input: CatalogInput) => Promise<string>;
};
const messages: Record<string, string> = {
  fields: "Check the required fields, slug and amounts. Use up to two decimals.",
  incomplete: "Select at least one product and one shipping destination.",
  price: "Check the costs, minimum prices and coverage of the agency fee for enabled products.",
  inactive: "Activate the partner account before enabling this catalog.",
  rate: "Enter the agreed commission rate, including zero if applicable.",
  language: "Enable the selected default language.",
  conflict: "The catalog changed in another session. Reload to review the current prices.",
  duplicate: "This slug is already taken. Choose a different one.",
  saved: "Catalog saved. Existing orders keep their original terms.",
};
const input =
  "mt-1 block h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base font-medium text-clinic-ink focus:border-clinic-navy focus:outline-none focus:ring-2 focus:ring-blue-100";
const panel = "rounded-2xl border border-border bg-white p-4 sm:p-6";
const label = "block min-w-0 text-xs font-semibold text-slate-600";
const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
const parse = (v: string) => (!v ? null : /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN);

export function CatalogEditor({ initial, name, feeBps, products, codes, save }: Props) {

  const [model, setModel] = useState(initial.model);
  const [rate, setRate] = useState(dollars(initial.poolBps));
  const [query, setQuery] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [rows, setRows] = useState(() =>
    initial.products.map((p) => ({
      productId: p.productId,
      active: p.active,
      price: dollars(p.priceCents),
      base: dollars(p.baseCents),
      floor: dollars(p.floorExtraCents),
    })),
  );
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const white = model === "WHITE_LABEL";
  const count = rows.filter((p) => p.active).length;
  function submit(data: FormData) {
    const field = (key: string) => String(data.get(key) ?? "").trim();
    const values = (key: string) => data.getAll(key).map(String);
    const payload = {
      ...initial,
      model,
      poolBps: white ? null : parse(rate),
      status: field("status"),
      brandName: field("brandName"),
      slug: field("slug"),
      accent: field("accent"),
      personLabel: field("personLabel"),
      partnerType: field("partnerType"),
      support: field("support"),
      languages: values("languages"),
      defaultLanguage: field("defaultLanguage"),
      states: values("states"),
      discountIds: values("discountIds"),
      products: rows.map((p) => ({
        productId: p.productId,
        active: p.active,
        priceCents: parse(p.price),
        baseCents: white ? parse(p.base) : null,
        floorExtraCents: parse(p.floor) ?? 0,
      })),
    } as CatalogInput;
    start(async () => {
      const outcome = await save(payload).catch(() => "failed");
      setNotice(outcome);
    });
  }
  return (
    <form
      className="mx-auto max-w-6xl space-y-5 pb-24"
      onChange={() => setNotice("")}
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <a
        href="/admin/partner-catalog"
        className="inline-flex items-center gap-1 text-sm font-semibold text-clinic-navy"
      >
        <ArrowLeft size={16} /> All partners
      </a>
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-clinic-ink">{name}</h2>
            <p className="mt-1 text-sm text-slate-500">These settings apply to the new catalog. Live order pricing stays unchanged.</p>
          </div>
          <label className={label}>
            Catalog status
            <select className={input} name="status" defaultValue={initial.status}>
              {initial.status === "DRAFT" && <option value="DRAFT">Draft · standard pricing</option>}
              <option value="ACTIVE">Active · catalog only</option>
              <option value="SUSPENDED">Suspended · pause preview</option>
            </select>
          </label>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className={label}>
            Display brand
            <input required name="brandName" className={input} defaultValue={initial.brandName} />
          </label>
          <label className={label}>
            Unique slug
            <input required name="slug" className={input} defaultValue={initial.slug} placeholder="partner-name" />
          </label>
          <label className={label}>
            Compensation
            <select
              className={input}
              value={model}
              onChange={(e) => setModel(e.target.value as CatalogInput["model"])}
            >
              <option value="COMMISSION">Percentage of margin</option>
              <option value="WHITE_LABEL">White-label margin</option>
            </select>
          </label>
          {!white && (
            <label className={label}>
              Agreed pool (%)
              <input
                className={input}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                inputMode="decimal"
                placeholder="Enter percentage"
              />
            </label>
          )}
        </div>
        <details className="mt-5 border-t border-border pt-4">
          <summary className="cursor-pointer text-sm font-semibold text-clinic-navy">
            Brand, language & support
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className={label}>
              Brand color
              <input type="color" className={input} name="accent" defaultValue={initial.accent} />
            </label>
            <label className={label}>
              Partner type
              <input className={input} name="partnerType" defaultValue={initial.partnerType} />
            </label>
            <label className={label}>
              Team member label
              <input className={input} name="personLabel" defaultValue={initial.personLabel} />
            </label>
            <label className={label}>
              Support contact
              <input className={input} name="support" defaultValue={initial.support} />
            </label>
            <label className={label}>
              Default language
              <select className={input} name="defaultLanguage" defaultValue={initial.defaultLanguage}>
                <option value="en">English</option>
                <option value="es">Spanish</option>
              </select>
            </label>
            <div className="flex items-center gap-4 text-sm">
              {(["en", "es"] as const).map((lang) => (
                <label key={lang}>
                  <input
                    type="checkbox"
                    name="languages"
                    value={lang}
                    defaultChecked={initial.languages.includes(lang)}
                  />{" "}
                  {lang === "en" ? "English" : "Spanish"}
                </label>
              ))}
            </div>
          </div>
        </details>
      </section>
      <section className={panel}>
        <h3 className="text-xl font-semibold text-clinic-ink">Products & pricing</h3>
        <p className="mt-1 text-sm text-slate-600">
          {white
            ? "Partners can set a patient price at or above your minimum. Their team shares the markup after its fee."
            : "The commission pool applies to the gross margin."}{" "}
          Internal costs stay private.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-border px-3">
            <Search size={17} />
            <input
              aria-label="Search products"
              className="h-11 w-full min-w-0 bg-transparent outline-none"
              placeholder="Search name or SKU"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enabled only (
            {count})
          </label>
        </div>
        {products.map((p, index) => {
          const row = rows[index];
          if ((enabled && !row.active) || !(p.title + " " + p.sku).toLowerCase().includes(query.trim().toLowerCase()))
            return null;
          const set = (patch: Partial<typeof row>) =>
            setRows((old) => old.map((r, i) => (i === index ? { ...r, ...patch } : r)));
          const min = parse(row.price) ?? 0;
          const retail = white ? Math.max(min, p.retail ?? 0) : min;
          const base = white ? (parse(row.base) ?? 0) : null;
          const cost = p.internalCostCents;
          const money = partnerEconomics(retail, cost, base, feeBps, parse(rate) ?? 0);
          const problem = !p.active
            ? "Inactive in master catalog"
            : !cost
              ? "Missing internal cost"
              : min < cost + (parse(row.floor) ?? 0)
                ? "Patient price below floor"
                : base !== null && (base < cost || base > min)
                  ? "Check partner price"
                  : money.companyNet < 0
                    ? "Margin cannot cover the fee"
                    : "";
          return (
            <article key={p.id} className="mt-5 border-t border-border pt-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-clinic-ink">{p.title}</h4>
                  <p className="mt-1 text-xs text-slate-500">
                    {p.sku} · List {usd(p.priceCents)} · Internal cost {cost ? usd(cost) : "missing"}
                  </p>
                </div>
                <label className="flex shrink-0 cursor-pointer items-center gap-2 py-1 text-sm font-semibold text-clinic-navy">
                  <input
                    className="size-5 accent-clinic-navy"
                    type="checkbox"
                    checked={row.active}
                    disabled={!row.active && (!p.active || !cost)}
                    onChange={(e) => set({ active: e.target.checked })}
                  />
                  Enabled
                </label>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {white && (
                  <label className={label}>
                    Partner price ($)
                    <input
                      inputMode="decimal"
                      className={input}
                      value={row.base}
                      onChange={(e) => set({ base: e.target.value })}
                    />
                  </label>
                )}
                <label className={label}>
                  {white ? "Patient minimum" : "Patient price"} ($)
                  <input
                    inputMode="decimal"
                    className={input}
                    value={row.price}
                    onChange={(e) => set({ price: e.target.value })}
                  />
                </label>
                <label className={label}>
                  Floor above cost ($)
                  <input
                    inputMode="decimal"
                    className={input}
                    value={row.floor}
                    onChange={(e) => set({ floor: e.target.value })}
                  />
                </label>
              </div>
              {problem && (row.active || !cost || !p.active) ? (
                <p className="mt-3 text-sm font-medium text-amber-800">{problem}</p>
              ) : (
                retail > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 rounded-xl bg-clinic-mist p-3 text-sm tabular-nums">
                    <span>
                      Patient <b>{usd(retail)}</b>
                    </span>
                    <span>
                      Margin <b>{usd(money.gross)}</b>
                    </span>
                    <span>
                      Agency fee ({feeBps / 100}%) <b>{usd(money.fee)}</b>
                    </span>
                    <span>
                      Team pool <b>{usd(money.pool)}</b>
                    </span>
                    <span>
                      GVH net <b>{usd(money.companyNet)}</b>
                    </span>
                  </div>
                )
              )}
            </article>
          );
        })}
      </section>
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">Shipping destinations & discounts</summary>
        <p className="my-4 text-sm text-slate-600">
          Only checked destinations and codes are available in this catalog.
        </p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {US_STATE_OPTIONS.map((s) => (
            <label className="py-1 text-sm" key={s.value}>
              <input
                type="checkbox"
                name="states"
                defaultChecked={initial.states.includes(s.value)}
                value={s.value}
              />{" "}
              {s.label}
            </label>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-4 border-t pt-4 text-sm">
          {codes.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                name="discountIds"
                value={c.id}
                defaultChecked={initial.discountIds.includes(c.id)}
              />{" "}
              {c.code}
              {!c.active && " (inactive)"}
            </label>
          ))}
          {!codes.length && "No discounts available."}
        </div>
      </details>
      <div className="sticky bottom-16 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-white/95 p-4 shadow-lg backdrop-blur lg:bottom-4">
        <span className="text-sm font-medium text-slate-600">
          {count} of {products.length} enabled
        </span>
        {notice && (
          <span role="status" className={notice === "saved" ? "text-sm text-emerald-800" : "text-sm text-red-700"}>
            {messages[notice] || "Could not save. Review your changes and retry."}
          </span>
        )}
        <button
          disabled={pending}
          className="flex items-center gap-2 rounded-xl bg-clinic-navy px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          <Check size={16} />
          {pending ? "Saving…" : "Save catalog"}
        </button>
      </div>
    </form>
  );
}

"use client";
import { useState, useTransition } from "react";
import { formatCurrency as usd } from "@/lib/products/catalog";
import { updateRetailPrice } from "../../products/pricing";
import { AGENCY_FEE_BPS, agencyFeeFromMarginCents } from "@/lib/discounts/calculations";
export function Retail({
  id,
  title,
  base,
  minimum,
  retail,
  revision,
}: {
  id: string;
  title: string;
  base: number;
  minimum: number;
  retail: number;
  revision: number;
}) {
  const [text, set] = useState((retail / 100).toFixed(2));
  const [error, fail] = useState(false);
  const [pending, start] = useTransition();
  const cents = Math.round(Number(text) * 100);
  const valid = /^\d{1,8}(\.\d{1,2})?$/.test(text) && cents >= minimum && cents <= 2147483647;
  const markup = cents - base,
    fee = agencyFeeFromMarginCents(markup, AGENCY_FEE_BPS);
  return (
    <div className="space-y-3 border-t py-5">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm">
        Your price {usd(base)} · Patient minimum {usd(minimum)}
      </p>
      <div className="flex flex-wrap gap-3">
        <label>
          Patient price ${" "}
          <input
            className="w-32 rounded-lg border p-2"
            inputMode="decimal"
            value={text}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button
          className="rounded-full bg-clinic-navy px-5 py-2 text-white disabled:opacity-50"
          disabled={!valid || pending || cents === retail}
          onClick={() =>
            start(async () => {
              try {
                fail(!(await updateRetailPrice(id, revision, cents)));
              } catch {
                fail(true);
              }
            })
          }
        >
          {pending ? "Saving…" : "Save price"}
        </button>
      </div>
      <p className="text-sm">
        {valid
          ? "Agency fee on markup " + usd(fee) + " · Team share " + usd(markup - fee)
          : "Check your minimum and enter a valid price."}
      </p>
      {error && <p role="alert">Unable to save. Refresh and check the latest price.</p>}
    </div>
  );
}

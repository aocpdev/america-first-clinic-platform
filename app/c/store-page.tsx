import { notFound } from "next/navigation";
import { publicStore } from "@/lib/partners/store";
import { paymentConfirmed } from "@/lib/partners/store-checkout";
import { Shop } from "./shop";
export async function StorePage({ code, query }: { code: string; query: { paid?: string; cancelled?: string } }) {
  const store = await publicStore(code);
  if (!store) notFound();
  const result =
    typeof query.paid === "string"
      ? (await paymentConfirmed(code, query.paid))
        ? "paid"
        : "pending"
      : query.cancelled === "1"
        ? "cancelled"
        : null;
  return <Shop key={code} store={store} result={result} />;
}

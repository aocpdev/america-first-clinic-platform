import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { RX_STORE } from "@/lib/partners/store-host";
import { publicStore } from "@/lib/partners/store";
import { Shop } from "./shop";
export async function CustomerShop({ code, lang }: { code: string; lang?: string }) {
  if (
    (await headers()).get("host")?.split(":")[0].toLowerCase() !== RX_STORE ||
    process.env.RX_STOREFRONT_ENABLED !== "true"
  )
    notFound();
  const store = await publicStore(code);
  if (!store) notFound();
  if (lang && store.languages.includes(lang)) store.language = lang;
  return <Shop store={store} />;
}

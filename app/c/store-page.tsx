import { storeRequest } from "@/lib/partners/store-request";
import { notFound } from "next/navigation";
import { publicStore } from "@/lib/partners/store";
import { consultationMode } from "@/lib/qualiphy/store-mode";
import { confirmedOrder } from "@/lib/partners/store-checkout";
import { Account } from "./account";
import { accountsEnabled, readAccount, storeContact } from "@/lib/partners/store-account";
import { createStoreAuth } from "@/lib/supabase/server";
import { Shop } from "./shop";
export async function StorePage({
  code,
  query,
}: {
  code: string;
  query: {
    paid?: string;
    cancelled?: string;
    lang?: string;
    account?: string;
    page?: string;
    bag?: string;
    order?: string;
  };
}) {
  const scope = await storeRequest(code);
  if (!scope) notFound();
  const store = await publicStore(code);
  if (!store) notFound();
  store.custom = scope.custom;
  if ((query.lang === "en" || query.lang === "es") && store.languages.includes(query.lang))
    store.language = query.lang;
  const enabled = accountsEnabled();
  const bag = query.bag === "1";
  const user = enabled ? (await (await createStoreAuth()).auth.getUser()).data.user : null;
  if (enabled && query.account === "1") {
    const page = typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page) ? Number(query.page) : 1;
    const orderId = typeof query.order === "string" ? query.order : undefined;
    const account = await readAccount(code, user, page, orderId);
    return <Account bag={bag} store={store} account={account} page={page} orderId={orderId} />;
  }
  const profile = user && (await storeContact(code, user));
  const payment = typeof query.paid === "string" ? await confirmedOrder(code, query.paid) : null;
  const result = payment
    ? "paid"
    : typeof query.paid === "string"
      ? "pending"
      : query.cancelled === "1"
        ? "cancelled"
        : null;
  const visitOrder = payment && payment.managed && enabled && consultationMode() ? payment.id : null;
  return (
    <Shop
      visitOrder={visitOrder}
      key={code}
      store={store}
      result={result}
      accounts={enabled}
      bag={bag}
      profile={profile}
    />
  );
}

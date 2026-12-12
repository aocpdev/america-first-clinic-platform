import { shareLink } from "@/lib/partners/store";
import { StoreLink } from "./store-link";

export async function PersonalStore({userId,companyId}:{userId:string;companyId:string}) {
  if (process.env.RX_LINKS_READY !== "true") return null;
  const link = await shareLink(userId,companyId);
  if (!link) return null;
  return <div data-clarity-mask="true">
    <p className="mb-2 text-sm text-slate-600">Catalog only. Ordering and commissions through this link are pending launch.</p>
    <StoreLink {...link}/>
  </div>;
}

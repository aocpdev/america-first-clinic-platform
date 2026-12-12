import { notFound } from "next/navigation";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { partnerNav } from "@/lib/constants/navigation";
import { requirePartner } from "@/lib/auth/current-user";
import { myBrand } from "@/lib/partners/store-brand";
import { domainProvider, proofRecord } from "@/lib/partners/brand-settings";
import { BrandEditor } from "./editor";
export default async function Page() {
  const user = await requirePartner();
  const s = await myBrand(user.id);
  if (!s) notFound();
  const b = s.branding;
  return (
    <SidebarShell nav={partnerNav} title="Brand & domain" eyebrow="Partner">
      <BrandEditor
        revision={b?.revision ?? 0}
        name={s.brandName}
        primary={b?.primaryColor ?? s.accent ?? "#164f44"}
        surface={b?.surfaceColor ?? "#eef5f1"}
        logo={b?.logo ?? null}
        url={"https://rx.govirtualhealth.com/store/" + s.slug}
        previewUrl={process.env.VERCEL ? undefined : "/store/" + s.slug}
        host={b?.hostname ?? null}
        active={!!b?.verifiedHost}
        supported={!!domainProvider()}
        proof={b?.hostname && b.challenge ? proofRecord(b.hostname, b.challenge) : null}
      />
    </SidebarShell>
  );
}

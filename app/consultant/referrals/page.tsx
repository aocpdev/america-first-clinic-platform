import { shareLink } from "@/lib/partners/store";
import { StoreLink } from "@/components/commissions/store-link";
import { requireApprovedConsultant } from "@/lib/auth/current-user";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { consultantNav } from "@/lib/constants/navigation";

export default async function ConsultantReferralsPage() {
  const user = await requireApprovedConsultant();
  const link = user.companyId && (await shareLink(user.id, user.companyId));
  return (
    <SidebarShell nav={consultantNav} eyebrow="Agent" title="Referrals">
      {link ? (
        <StoreLink {...link} />
      ) : (
        <p className="rounded-2xl bg-white p-6">
          Your store link will appear here once your partner catalog is active and available for sharing.
        </p>
      )}
    </SidebarShell>
  );
}

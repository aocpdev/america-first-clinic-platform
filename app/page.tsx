import { brandedStores, storeHost } from "@/lib/partners/store-host";
import { requestHost } from "@/lib/partners/store-request";
import { domainSettings } from "@/lib/partners/store-brand";
import { notFound } from "next/navigation";
import { StorePage } from "@/app/c/store-page";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { dashboardPathForRole } from "@/lib/auth/redirects";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  if (!brandedStores()) return {};
  const host = await requestHost();
  if (storeHost(host) !== "brand") return {};
  const settings = await domainSettings(host);
  return {
    title: settings?.brandName ?? "Wellness store",
    description: "Shop and manage your orders.",
    robots: { index: false, follow: false },
    referrer: "no-referrer" as const,
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string; account?: string }>;
}) {
  if (brandedStores()) {
    const host = await requestHost();
    if (storeHost(host) === "brand") {
      const settings = await domainSettings(host);
      if (!settings) notFound();
      return <StorePage code={"@" + settings.slug} query={await searchParams} />;
    }
  }
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  if (user.role === "CONSULTANT" && user.status !== "ACTIVE") {
    redirect("/pending-approval");
  }

  redirect(dashboardPathForRole(user.role));
}

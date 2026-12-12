import { CustomerShop } from "@/components/partner-preview/public";
export const metadata = { title: "Wellness store", robots: { index: false, follow: false } };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ consultantSlug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  return <CustomerShop code={(await params).consultantSlug} lang={(await searchParams).lang} />;
}

import { CustomerShop } from "@/components/partner-preview/public";
export const metadata = { title: "Wellness store", robots: { index: false, follow: false } };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  return <CustomerShop code={"@" + (await params).slug} lang={(await searchParams).lang} />;
}

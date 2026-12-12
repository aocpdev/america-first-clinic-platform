import { notFound } from "next/navigation";
import { StorePage } from "@/app/c/store-page";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Wellness store",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ paid?: string; cancelled?: string }>;
}) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  return <StorePage code={"@" + slug} query={await searchParams} />;
}

import { notFound } from "next/navigation";
import { StorePage } from "../store-page";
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
  params: Promise<{ consultantSlug: string }>;
  searchParams: Promise<{ paid?: string; cancelled?: string }>;
}) {
  const { consultantSlug } = await params;
  if (consultantSlug.startsWith("@")) notFound();
  return <StorePage code={consultantSlug} query={await searchParams} />;
}

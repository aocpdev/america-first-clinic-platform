import { redirect } from "next/navigation";
import { rxBasePath } from "@/lib/products/rx-catalog";

// Old preview bookmarks now use the same product, cart and payment flow.
export default async function RxReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ref?: string | string[] }>;
}) {
  const [{ slug }, { ref }, base] = await Promise.all([params, searchParams, rxBasePath()]);
  const suffix = typeof ref === "string" ? "?ref=" + encodeURIComponent(ref) : "";
  redirect(base + "/products/" + encodeURIComponent(slug) + suffix);
}

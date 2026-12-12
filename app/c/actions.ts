"use server";
import { previewStore, startStoreCheckout } from "@/lib/partners/store-checkout";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CatalogError } from "@/lib/partners/catalog";
import { storesEnabled } from "@/lib/partners/store";
import { z } from "zod";
function failure(error: unknown) {
  return {
    error: error instanceof CatalogError ? error.message : error instanceof z.ZodError ? "fields" : "unavailable",
  } as const;
}
export async function reviewCart(data: unknown) {
  try {
    return { quote: await previewStore(data) };
  } catch (error) {
    return failure(error);
  }
}
export async function checkoutCart(data: unknown) {
  if (
    !storesEnabled() ||
    process.env.PORTAL_STORE_TEST_CHECKOUT !== "true" ||
    process.env.VERCEL_ENV === "production"
  )
    return { error: "unavailable" };
  try {
    const auth = await createSupabaseServerClient();
    const {
      data: { user },
    } = await auth.auth.getUser();
    return { url: await startStoreCheckout(data, user) };
  } catch (error) {
    return failure(error);
  }
}

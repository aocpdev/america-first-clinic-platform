"use server";
import { storeRequest } from "@/lib/partners/store-request";
import { previewStore, startStoreCheckout } from "@/lib/partners/store-checkout";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { accountsEnabled } from "@/lib/partners/store-account";
import { createStoreAuth, createSupabaseServerClient } from "@/lib/supabase/server";
import { CatalogError } from "@/lib/partners/catalog";
import { storesEnabled } from "@/lib/partners/store";
import { z } from "zod";
function failure(error: unknown) {
  return {
    error:
      error instanceof CatalogError ? error.message : error instanceof z.ZodError ? "fields" : "unavailable",
  } as const;
}
export async function reviewCart(data: unknown) {
  try {
    if (!(await storeRequest((data as { code?: unknown })?.code))) return { error: "unavailable" } as const;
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
    const scope = await storeRequest((data as { code?: unknown })?.code);
    if (!scope) return { error: "unavailable" };
    const auth = accountsEnabled() ? await createStoreAuth() : await createSupabaseServerClient();
    const {
      data: { user },
    } = await auth.auth.getUser();
    let proof: string | undefined;
    if (accountsEnabled() && !user) {
      const jar = await cookies();
      proof = jar.get("gvh-store-guest")?.value;
      if (!proof || !/^[0-9a-f]{64}$/.test(proof)) proof = randomBytes(32).toString("hex");
      jar.set("gvh-store-guest", proof, {
        httpOnly: true,
        secure: process.env.NEXT_PUBLIC_PORTAL_URL?.startsWith("https://") ?? true,
        sameSite: "lax",
        path: "/",
        maxAge: 86400,
      });
    }
    return { url: await startStoreCheckout(data, user, proof, scope) };
  } catch (error) {
    return failure(error);
  }
}

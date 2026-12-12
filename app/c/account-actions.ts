"use server";
import { storeRequest } from "@/lib/partners/store-request";
import { openVisit } from "@/lib/qualiphy/store-consultation";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { createStoreAuth } from "@/lib/supabase/server";
import { accountChallenge, accountsEnabled, verifyAccount } from "@/lib/partners/store-account";
import { storePath } from "./store-path";

export async function accountLogin(
  code: string,
  lang: string,
  bag: boolean,
  orderId: string | undefined,
  _previous: { sent?: string; failed?: boolean },
  form: FormData,
): Promise<{ sent?: string; failed?: boolean }> {
  const email = z.string().trim().toLowerCase().email().max(254).safeParse(form.get("email"));
  const scope = await storeRequest(code);
  if (!accountsEnabled() || !email.success || !scope) return { failed: true };
  const token = form.get("token");
  const sent = email.data;
  const fail = { sent, failed: true };
  try {
    const proof = (await cookies()).get("gvh-store-guest")?.value;
    const challenge = await accountChallenge(code, sent, proof);
    // Only persist a session after verifying the customer role and the brand.
    const auth = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      },
    ).auth;
    if (token === null) {
      if (challenge)
        await auth.signInWithOtp({ email: sent, options: { shouldCreateUser: challenge.create } });
      return { sent };
    }
    if (!challenge || typeof token !== "string" || !/^\d{6,10}$/.test(token.trim())) return fail;
    const {
      data: { user, session },
      error,
    } = await auth.verifyOtp({ type: "email", email: sent, token: token.trim() });
    if (
      error ||
      !session ||
      !user ||
      user.email?.toLowerCase() !== sent ||
      !(await verifyAccount(code, user, proof))
    )
      return fail;
    const client = await createStoreAuth();
    const saved = await client.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (saved.error || saved.data.user?.id !== user.id) return fail;
    if (challenge.create) (await cookies()).delete("gvh-store-guest");
  } catch {
    return token === null ? { sent } : fail;
  }
  const order = z.string().uuid().safeParse(orderId);
  redirect(
    storePath(code, lang, scope.custom) +
      (bag ? "&bag=1" : "&account=1" + (order.success ? "&order=" + order.data : "")),
  );
}

export async function accountLogout(code: string, lang: string) {
  const scope = await storeRequest(code);
  if (!accountsEnabled() || !scope) return;
  const client = await createStoreAuth();
  try {
    await client.auth.signOut({ scope: "local" });
  } finally {
    const jar = await cookies();
    for (const { name } of jar.getAll()) if (/^gvh-store-session(\.\d+)?$/.test(name)) jar.delete(name);
    jar.delete("gvh-store-guest");
  }
  redirect(storePath(code, lang, scope.custom));
}

export async function startVisit(code: string, id: string, demo: boolean) {
  if (
    !accountsEnabled() ||
    typeof code !== "string" ||
    typeof demo !== "boolean" ||
    !(await storeRequest(code))
  )
    return null;
  const client = await createStoreAuth();
  const {
    data: { user },
  } = await client.auth.getUser();
  const destination = await openVisit(code, id, user, demo);
  if (destination && destination !== "demo") redirect(destination);
  return destination;
}

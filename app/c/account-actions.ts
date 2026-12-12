"use server";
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
  _previous: { sent?: string; failed?: boolean },
  form: FormData,
): Promise<{ sent?: string; failed?: boolean }> {
  const email = z.string().trim().toLowerCase().email().max(254).safeParse(form.get("email"));
  if (!accountsEnabled() || !email.success) return { failed: true };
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
  redirect(storePath(code, lang) + (bag ? "&bag=1" : "&account=1"));
}

export async function accountLogout(code: string, lang: string) {
  if (!accountsEnabled()) return;
  const client = await createStoreAuth();
  try {
    await client.auth.signOut({ scope: "local" });
  } finally {
    const jar = await cookies();
    for (const { name } of jar.getAll()) if (/^gvh-store-session(\.\d+)?$/.test(name)) jar.delete(name);
    jar.delete("gvh-store-guest");
  }
  redirect(storePath(code, lang));
}

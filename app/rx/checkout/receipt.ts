import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { RX_PAYMENT_SOURCE } from "@/lib/payments/rx-stripe-policy";
import { getCompanyStripeRuntimeConfig } from "@/lib/payments/stripe-config";

// This short-lived proof is never included in the URL or Stripe metadata.
// It authorizes a minimal payment status for this order only, never an account.
function proof(secret: string, companyId: string, id: string, expires: number) {
  return createHmac("sha256", secret)
    .update(["rx-receipt-v1", companyId, id, expires].join(":"))
    .digest("base64url");
}
export async function rememberReceipt(companyId: string, id: string, secret: string) {
  const expires = Date.now() + 86400000;
  (await cookies()).set("rx_receipt_" + id, expires + "." + proof(secret, companyId, id, expires), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 86400,
    path: "/",
  });
}
export async function receiptOrder(companyId: string, id: unknown) {
  if (typeof id !== "string" || !z.string().uuid().safeParse(id).success) return null;
  const [time, token] = ((await cookies()).get("rx_receipt_" + id)?.value ?? "").split(".");
  if (!token || !Number.isSafeInteger(Number(time)) || Number(time) <= Date.now()) return null;
  const { webhookSecret } = await getCompanyStripeRuntimeConfig(companyId);
  if (!webhookSecret || token !== proof(webhookSecret, companyId, id, Number(time))) return null;
  return prisma.order.findFirst({
    where: { id, companyId, referralSource: RX_PAYMENT_SOURCE, paymentProviderCode: "stripe" },
    select: {
      id: true,
      customerId: true,
      totalCents: true,
      paymentStatus: true,
      items: { select: { productId: true, quantity: true } },
    },
  });
}

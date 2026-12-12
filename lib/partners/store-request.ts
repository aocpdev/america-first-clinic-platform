import { headers } from "next/headers";
import { prisma } from "@/lib/db/prisma";
import { resolveStore } from "./store";
import { domainSettings, shopOrigin } from "./store-brand";
import { brandedStores, storeHost, RX_STORE } from "./store-host";
export async function requestHost() {
  return ((await headers()).get("host") || "").toLowerCase().replace(/:\d+$/, "");
}
export async function storeRequest(code: unknown) {
  if (typeof code !== "string") return null;
  const host = await requestHost();
  const type = storeHost(host);
  if (type === "local") return { origin: shopOrigin(), custom: false };
  if (type === "rx") return { origin: "https://" + RX_STORE, custom: false };
  if (!brandedStores() && type === "internal") return { origin: shopOrigin(), custom: false };
  if (!brandedStores() || type !== "brand") return null;
  const settings = await domainSettings(host);
  if (!settings) return null;
  const ref = await resolveStore(prisma, code);
  if (!ref || ref.owner.partnerProfileId !== settings.partnerProfileId) return null;
  return { origin: "https://" + host, custom: true };
}

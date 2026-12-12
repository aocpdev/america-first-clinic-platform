import { prisma } from "@/lib/db/prisma";
import type { Prisma } from "@prisma/client";
import { portalBaseUrl } from "@/lib/urls";
import { brandedStores, localHost, storeAddress, storeHost, RX_STORE } from "./store-host";

type Tx = Prisma.TransactionClient;
export function shopOrigin() {
  const local = new URL(portalBaseUrl());
  return !process.env.VERCEL && localHost(local.hostname) ? local.origin : "https://" + RX_STORE;
}
export async function brandFor(tx: Tx, partnerProfileId: string) {
  if (!brandedStores()) return null;
  return tx.storeBrand.findFirst({
    where: { partnerProfileId, settings: { status: "ACTIVE", model: "WHITE_LABEL" } },
    select: { primaryColor: true, surfaceColor: true, logo: true, verifiedHost: true },
  });
}
export async function storefrontUrl(tx: Tx, id: string, code: string) {
  const domain = (await brandFor(tx, id))?.verifiedHost;
  return storeAddress(domain ? "https://" + domain : shopOrigin(), code, !!domain);
}
export async function myBrand(userId: string) {
  if (!brandedStores()) return null;
  const partner = await prisma.partnerProfile.findUnique({
    where: { userId },
    select: {
      companyId: true,
      user: { select: { companyId: true, role: true, isActive: true, status: true } },
      catalogSettings: {
        select: {
          partnerProfileId: true,
          companyId: true,
          brandName: true,
          slug: true,
          status: true,
          model: true,
          accent: true,
          branding: true,
        },
      },
    },
  });
  const s = partner?.catalogSettings;
  return s &&
    s.model === "WHITE_LABEL" &&
    s.status === "ACTIVE" &&
    s.companyId === partner.companyId &&
    partner.user.companyId === s.companyId &&
    partner.user.role === "PARTNER" &&
    partner.user.isActive &&
    partner.user.status === "ACTIVE"
    ? s
    : null;
}
export async function domainSettings(host: string) {
  if (!brandedStores() || storeHost(host) !== "brand") return null;
  const row = await prisma.storeBrand.findUnique({
    where: { verifiedHost: host },
    select: {
      settings: {
        select: { partnerProfileId: true, brandName: true, slug: true, model: true, status: true },
      },
    },
  });
  const settings = row?.settings;
  return settings?.status === "ACTIVE" && settings.model === "WHITE_LABEL" ? settings : null;
}

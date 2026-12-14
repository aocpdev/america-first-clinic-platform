import { rxShopProductWhere } from "@/lib/products/rx-telehealth";
import { isWeightLossCategory } from "@/lib/products/rx-weight-loss";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { brandFor, storefrontUrl } from "./store-brand";
import { catalogEnabled, menuProducts, partnerCatalog, CatalogError } from "./catalog";

export const storesEnabled = () => catalogEnabled() && process.env.PORTAL_STOREFRONTS === "true";
type Tx = Prisma.TransactionClient;
const permanent = /^gv_[a-f0-9]{32}$/;

export async function seller(tx: Tx, userId: string, companyId: string) {
  const user = await tx.user.findFirst({
    where: { id: userId, companyId, status: "ACTIVE", isActive: true },
    select: {
      role: true,
      firstName: true,
      lastName: true,
      consultantProfile: true,
      partnerProfile: true,
      managerProfile: true,
      groupLeaderProfile: true,
    },
  });
  if (!user) return null;
  const agent = user.role === "CONSULTANT" ? user.consultantProfile : null;
  const leader = user.role === "GROUP_LEADER" ? user.groupLeaderProfile : null;
  const manager = user.role === "MANAGER" ? user.managerProfile : null;
  const partner = user.role === "PARTNER" ? user.partnerProfile : null;
  const profile = agent ?? leader ?? manager ?? partner;
  const partnerId = (agent ?? leader ?? manager)?.partnerProfileId ?? partner?.id;
  if (!profile || profile.companyId !== companyId || !partnerId) return null;
  const groupLeaderProfileId = leader?.id ?? agent?.groupLeaderProfileId ?? null;
  const active = { companyId, isActive: true, status: "ACTIVE" as const };
  const group = groupLeaderProfileId
    ? await tx.groupLeaderProfile.findFirst({
        where: {
          id: groupLeaderProfileId,
          companyId,
          partnerProfileId: partnerId,
          user: { ...active, role: "GROUP_LEADER" },
        },
      })
    : null;
  if (
    groupLeaderProfileId &&
    (!group || (agent?.managerProfileId && group.managerProfileId !== agent.managerProfileId))
  )
    return null;
  const managerProfileId = manager?.id ?? group?.managerProfileId ?? agent?.managerProfileId ?? null;
  if (
    managerProfileId &&
    !(await tx.managerProfile.count({
      where: {
        id: managerProfileId,
        partnerProfileId: partnerId,
        companyId,
        user: { ...active, role: "MANAGER" },
      },
    }))
  )
    return null;
  const settings = await partnerCatalog(tx, companyId, partnerId).catch((error) => {
    if (error instanceof CatalogError) return null;
    throw error;
  });
  if (settings?.status !== "ACTIVE" || !settings.states.length) return null;
  const workspace: "consultant" | "manager" | "group_leader" | "partner" = agent
    ? "consultant"
    : leader
      ? "group_leader"
      : manager
        ? "manager"
        : "partner";
  return {
    settings,
    name: partner ? null : [user.firstName, user.lastName?.slice(0, 1)].filter(Boolean).join(" ") || null,
    owner: {
      companyId,
      actorUserId: userId,
      workspace,
      partnerProfileId: partnerId,
      managerProfileId,
      groupLeaderProfileId,
      consultantProfileId: agent?.id ?? null,
    },
  };
}

export async function shareLink(userId: string, companyId: string) {
  if (!storesEnabled()) return null;
  return prisma.$transaction(async (tx) => {
    const ref = await seller(tx, userId, companyId);
    if (!ref) return null;
    const link =
      (await tx.portalStoreLink.findUnique({ where: { userId } })) ??
      (await tx.portalStoreLink.upsert({
        where: { userId },
        update: { userId },
        create: { userId, companyId, code: "gv_" + randomBytes(16).toString("hex") },
      }));
    if (link.companyId !== companyId) return null;
    return {
      url: await storefrontUrl(tx, ref.owner.partnerProfileId, link.code),
      brand: ref.settings.brandName,
    };
  });
}

export async function resolveStore(tx: Tx, code: string) {
  if (!storesEnabled()) return null;
  if (/^@[a-z0-9-]{1,80}$/.test(code)) {
    const brand = await tx.partnerSettings.findUnique({
      where: { slug: code.slice(1) },
      select: { companyId: true, partner: { select: { userId: true } } },
    });
    return brand ? seller(tx, brand.partner.userId, brand.companyId) : null;
  }
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(code)) return null;
  if (permanent.test(code)) {
    const link = await tx.portalStoreLink.findUnique({ where: { code } });
    return link ? seller(tx, link.userId, link.companyId) : null;
  }
  // Printed agent links have priority. Never follow a stored external destination.
  const agent =
    (await tx.consultantProfile.findUnique({ where: { referralSlug: code } })) ??
    (await tx.consultantProfile.findUnique({ where: { referralCode: code } }));
  if (agent) {
    const ref = await seller(tx, agent.userId, agent.companyId);
    return ref?.owner.consultantProfileId === agent.id ? ref : null;
  }
  const aliases = await tx.referralLink.findMany({
    where: { OR: [{ slug: code }, { code }] },
    take: 2,
    include: { consultantProfile: true },
  });
  if (aliases.length !== 1 || aliases[0].companyId !== aliases[0].consultantProfile.companyId) return null;
  const alias = aliases[0].consultantProfile;
  const ref = await seller(tx, alias.userId, alias.companyId);
  return ref?.owner.consultantProfileId === alias.id ? ref : null;
}

export async function publicStore(code: string, expected?: {companyId:string;partnerProfileId:string}) {
  const ref = await resolveStore(prisma, code);
  if (!ref) return null;
  const { settings, name } = ref;
  if(expected && (settings.companyId!==expected.companyId || settings.partnerProfileId!==expected.partnerProfileId)) return null;
  const brand = await brandFor(prisma, settings.partnerProfileId);
  const products = await prisma.product.findMany({
    where: {
      ...rxShopProductWhere(settings.companyId),
      id: { in: settings.products.filter((p) => p.active).map((p) => p.productId) },
    },
    select: {
      id: true,
      companyId: true,
      active: true,
      title: true,
      description: true,
      priceCents: true,
      internalCostCents: true,
      category: { select: { name: true } },
      images: { select: { url: true }, orderBy: { sortOrder: "asc" }, take: 1 },
    },
    orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
  });
  const items = menuProducts(settings, products)
    .map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      category: p.category.name,
      price: p.priceCents,
      image: p.images[0]?.url ?? null,
    }))
    .sort((a, b) => Number(isWeightLossCategory(b.category)) - Number(isWeightLossCategory(a.category)));
  return {
    code,
    name,
    brand: settings.brandName,
    custom: false,
    logo: brand?.logo ?? null,
    primary: brand?.primaryColor ?? null,
    surface: brand?.surfaceColor ?? null,
    accent: brand?.primaryColor ?? settings.accent,
    support: settings.support,
    revision: settings.revision,
    states: settings.states,
    languages: settings.languages,
    language: settings.defaultLanguage,
    items,
  };
}
export type Store = NonNullable<Awaited<ReturnType<typeof publicStore>>>;

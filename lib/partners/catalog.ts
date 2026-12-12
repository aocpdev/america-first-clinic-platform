import { partnerEconomics } from "./money";
import { AGENCY_FEE_BPS } from "@/lib/discounts/calculations";
import type { PartnerProduct, PartnerSettings, Prisma, Product } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { isUsStateCode } from "@/lib/locations/us-states";

export const catalogEnabled = () => process.env.PORTAL_PARTNER_CATALOG === "true";
export class CatalogError extends Error {}
export function ensure(ok: unknown, code: string): asserts ok {
  if (!ok) throw new CatalogError(code);
}

const cents = z.number().int().positive().max(2147483647);
const label = z.string().trim().max(80);
const language = z.enum(["en", "es"]);
const unique = (values: string[]) => new Set(values).size === values.length;
export const settingsSchema = z.object({
  partnerProfileId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(80),
  status: z.enum(["ACTIVE", "DRAFT", "SUSPENDED"]),
  brandName: label.min(1),
  partnerType: label,
  personLabel: label,
  accent: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .or(z.literal("")),
  support: z.string().trim().max(250),
  defaultLanguage: language,
  languages: z.array(language).min(1).refine(unique),
  states: z.array(z.string().length(2).toUpperCase().refine(isUsStateCode)).refine(unique),
  model: z.enum(["COMMISSION", "WHITE_LABEL"]),
  poolBps: z.number().int().min(0).max(10000).nullable(),
  discountIds: z.array(z.string().uuid()).refine(unique),
  products: z
    .array(
      z.object({
        productId: z.string().uuid(),
        active: z.boolean(),
        priceCents: cents.nullable(),
        baseCents: cents.nullable(),
        floorExtraCents: z.number().int().min(0).max(2147483647),
      }),
    )
    .refine((rows) => unique(rows.map((row) => row.productId))),
});
export type CatalogInput = z.infer<typeof settingsSchema>;
type Price = Pick<PartnerProduct, "priceCents" | "baseCents" | "floorExtraCents">;
export function validPrice(model: string, row: Price, product: Pick<Product, "active" | "internalCostCents">) {
  const cost = product.internalCostCents;
  if (!product.active || cost <= 0 || !row.priceCents || row.priceCents < cost + row.floorExtraCents) return false;
  return (
    model === "COMMISSION" ||
    (model === "WHITE_LABEL" && !!row.baseCents && row.baseCents >= cost && row.baseCents <= row.priceCents)
  );
}

export async function saveCatalog(actorId: string, input: unknown) {
  ensure(catalogEnabled(), "disabled");
  const parsed = settingsSchema.safeParse(input);
  ensure(parsed.success, "fields");
  const { products, revision, partnerProfileId, ...fields } = parsed.data;
  const active = fields.status === "ACTIVE";
  if (fields.model === "WHITE_LABEL") fields.poolBps = null;
  ensure(fields.languages.includes(fields.defaultLanguage), "language");
  if (active) {
    ensure(fields.states.length && products.some((row) => row.active), "incomplete");
    ensure(fields.model !== "COMMISSION" || fields.poolBps !== null, "rate");
  }
  return prisma.$transaction(
    async (tx) => {
      const actor = await tx.user.findFirst({
        where: { id: actorId, role: { in: ["COMPANY_ADMIN", "SUPER_ADMIN"] }, isActive: true, status: "ACTIVE" },
        select: { companyId: true },
      });
      ensure(actor?.companyId, "access");
      const companyId = actor.companyId;
      const partner = await tx.partnerProfile.findFirst({
        where: { id: partnerProfileId, companyId, user: { companyId, role: "PARTNER" } },
        include: { user: { select: { status: true, isActive: true } }, catalogSettings: true },
      });
      ensure(partner, "access");
      const prior = partner.catalogSettings;
      ensure(!prior || prior.companyId === companyId, "access");
      ensure((prior?.revision ?? 0) === revision, "conflict");
      ensure(!prior || prior.status === "DRAFT" || fields.status !== "DRAFT", "transition");
      if (active) ensure(partner.user.isActive && partner.user.status === "ACTIVE", "inactive");
      const master = await tx.product.findMany({
        where: { companyId, id: { in: products.map((p) => p.productId) } },
        select: { id: true, active: true, internalCostCents: true },
      });
      const byId = new Map(master.map((p) => [p.id, p]));
      ensure(master.length === products.length, "access");
      ensure(
        (await tx.discount.count({ where: { companyId, id: { in: fields.discountIds } } })) ===
          fields.discountIds.length,
        "access",
      );
      for (const row of products) {
        if (fields.model === "COMMISSION") row.baseCents = null;
        if (row.active) {
          const product = byId.get(row.productId)!;
          ensure(validPrice(fields.model, row, product), "price");
          if (active)
            ensure(
              partnerEconomics(
                row.priceCents!,
                product.internalCostCents,
                row.baseCents,
                AGENCY_FEE_BPS,
                fields.poolBps ?? 0,
              ).companyNet >= 0,
              "price",
            );
        }
      }
      const data = { ...fields, companyId, revision: revision + 1 };
      if (prior) {
        const saved = await tx.partnerSettings.updateMany({ where: { partnerProfileId, companyId, revision }, data });
        ensure(saved.count === 1, "conflict");
      } else {
        await tx.partnerSettings.create({ data: { ...data, partnerProfileId } });
      }
      // Preserve partner increases across unrelated admin edits. Raising the
      // minimum above a previous override retires it, never the other way around.
      const oldPrices = new Map(
        (await tx.partnerProduct.findMany({ where: { partnerProfileId } })).map((p) => [
          p.productId,
          p.partnerRetailCents,
        ]),
      );
      await tx.partnerProduct.deleteMany({ where: { partnerProfileId } });
      await tx.partnerProduct.createMany({
        data: products.map((row) => {
          const previous = oldPrices.get(row.productId);
          const partnerRetailCents =
            fields.model === "WHITE_LABEL" && previous && row.priceCents && previous > row.priceCents
              ? previous
              : null;
          return { ...row, partnerProfileId, partnerRetailCents };
        }),
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "PARTNER_CATALOG_SAVED",
          resource: "PartnerSettings",
          resourceId: partnerProfileId,
          metadata: { ...data, products },
        },
      });
      return data.revision;
    },
    { isolationLevel: "Serializable" },
  );
}

type Catalog = PartnerSettings & { products: PartnerProduct[]; feeBps: number };
export async function partnerCatalog(
  tx: Prisma.TransactionClient,
  companyId: string,
  partnerId?: string | null,
): Promise<Catalog | null> {
  if (!catalogEnabled() || !partnerId) return null;
  const partner = await tx.partnerProfile.findFirst({
    where: { companyId, id: partnerId, user: { companyId, role: "PARTNER" } },
    select: { user: { select: { status: true, isActive: true } }, catalogSettings: { include: { products: true } } },
  });
  ensure(partner, "access");
  const settings = partner.catalogSettings;
  if (!settings) return null;
  ensure(settings.companyId === companyId, "access");
  if (settings.status === "DRAFT") return null;
  return {
    ...settings,
    feeBps: AGENCY_FEE_BPS,
    status: partner.user.isActive && partner.user.status === "ACTIVE" ? settings.status : "SUSPENDED",
  };
}

export function menuProducts<
  T extends Pick<Product, "id" | "priceCents" | "internalCostCents" | "active" | "companyId">,
>(settings: Catalog | null, products: T[]) {
  const prices = new Map(settings?.products.map((row) => [row.productId, row]));
  return products.flatMap((product) => {
    const row = prices.get(product.id);
    if (
      settings &&
      (settings.status !== "ACTIVE" ||
        product.companyId !== settings.companyId ||
        !row?.active ||
        !validPrice(settings.model, row, product))
    )
      return [];
    const minimumCents = row?.priceCents ?? product.priceCents;
    const priceCents =
      settings?.model === "WHITE_LABEL" ? Math.max(minimumCents, row?.partnerRetailCents ?? 0) : minimumCents;
    const baseCents = settings?.model === "WHITE_LABEL" ? (row?.baseCents ?? null) : null;
    const poolCents = settings
      ? partnerEconomics(priceCents, product.internalCostCents, baseCents, settings.feeBps, settings.poolBps ?? 0)
          .pool
      : null;
    return [
      { ...product, priceCents, minimumCents, baseCents, poolCents, floorExtraCents: row?.floorExtraCents ?? 0 },
    ];
  });
}

export async function changeRetail(actorId: string, productId: string, revision: number, priceCents: number) {
  ensure(
    catalogEnabled() &&
      cents.safeParse(priceCents).success &&
      z.string().uuid().safeParse(productId).success &&
      Number.isSafeInteger(revision),
    "fields",
  );
  return prisma.$transaction(
    async (tx) => {
      const partner = await tx.partnerProfile.findUnique({
        where: { userId: actorId },
        include: {
          user: {
            select: { isActive: true, role: true, status: true, companyId: true },
          },
        },
      });
      ensure(
        partner &&
          partner.user.companyId === partner.companyId &&
          partner.user.role === "PARTNER" &&
          partner.user.isActive &&
          partner.user.status === "ACTIVE",
        "access",
      );
      const { companyId, id: partnerProfileId } = partner;
      const settings = await partnerCatalog(tx, companyId, partnerProfileId);
      ensure(settings?.status === "ACTIVE" && settings.model === "WHITE_LABEL", "access");
      const product = await tx.product.findFirst({ where: { id: productId, companyId, active: true } });
      const item = product && menuProducts(settings, [product])[0];
      ensure(item && priceCents >= item.minimumCents, "price");
      const saved = await tx.partnerSettings.updateMany({
        where: { companyId, partnerProfileId, revision },
        data: { revision: { increment: 1 } },
      });
      ensure(saved.count === 1, "conflict");
      await tx.partnerProduct.update({
        where: { partnerProfileId_productId: { partnerProfileId, productId } },
        data: { partnerRetailCents: priceCents === item.minimumCents ? null : priceCents },
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "PARTNER_PRICE_CHANGED",
          resource: "PartnerProduct",
          resourceId: productId,
          metadata: { partnerProfileId, previousCents: item.priceCents, priceCents, revision: revision + 1 },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
}

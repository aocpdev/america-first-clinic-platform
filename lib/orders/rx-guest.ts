import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { normalizePhoneToE164 } from "../phone";

export const rxGuestSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email(),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}$/)
      .transform((value) => normalizePhoneToE164(value)!),
    birthSex: z.enum(["MALE", "FEMALE", "PREFER_NOT_TO_SAY"]),
    dateOfBirth: z
      .string()
      .date()
      .refine((value) => {
        const today = new Date();
        // Require the full eighteenth birthday, including month and day.
        return (
          value >= "1900-01-01" &&
          value <= String(today.getUTCFullYear() - 18) + today.toISOString().slice(4, 10)
        );
      }),
  })
  .strict();

// Count failed attempts too. No names, phone numbers, DOB or raw IPs in the log.
export async function limitRxAttempts(db: PrismaClient, companyId: string, email: string, ip: string | null) {
  const digest = (value: string) =>
    createHash("sha256")
      .update(companyId + ":" + value)
      .digest("hex");
  const resourceId = digest(email);
  const address = ip ? digest(ip) : null;
  await db.$transaction(async (tx) => {
    const action = "RX_CHECKOUT_ATTEMPT";
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${companyId + action},0))`;
    const where = { companyId, action, createdAt: { gte: new Date(Date.now() - 900000) } };
    if (
      (await tx.auditLog.count({ where: { ...where, resourceId } })) >= 10 ||
      (address && (await tx.auditLog.count({ where: { ...where, ipAddress: address } })) >= 40)
    )
      throw new Error("RX_TRY_LATER");
    await tx.auditLog.create({
      data: { companyId, action, resource: "Checkout", resourceId, ipAddress: address },
    });
  });
}

// Guest matching is only for placing a new order. Never grant a session, read back
// saved addresses, link logins, change demographics, or expose purchase history.
export async function guestBuyer(tx: Prisma.TransactionClient, companyId: string, raw: unknown) {
  const guest = rxGuestSchema.parse(raw);
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${companyId + ":" + guest.email},0))`;
  const matches = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Customer" WHERE "companyId"=${companyId}::uuid
    AND lower(trim(email))=${guest.email} LIMIT 2 FOR UPDATE`;
  if (!matches.length)
    return tx.customer.create({
      data: {
        ...guest,
        companyId,
        dateOfBirth: new Date(guest.dateOfBirth),
        tags: [],
      },
    });
  const found = await tx.customer.findUniqueOrThrow({ where: { id: matches[0].id } });
  const normalize = (s: string | null) => s?.trim().toLowerCase().replace(/\s+/g, " ");
  if (
    matches.length !== 1 ||
    !found.dateOfBirth ||
    found.dateOfBirth.toISOString().slice(0, 10) !== guest.dateOfBirth ||
    normalizePhoneToE164(found.phone) !== guest.phone ||
    normalize(found.firstName) !== normalize(guest.firstName) ||
    normalize(found.lastName) !== normalize(guest.lastName) ||
    (found.birthSex !== "PREFER_NOT_TO_SAY" &&
      guest.birthSex !== "PREFER_NOT_TO_SAY" &&
      found.birthSex !== guest.birthSex)
  )
    throw new Error("RX_GUEST_REVIEW");
  return found;
}

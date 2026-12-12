"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/current-user";
import { changeRetail } from "@/lib/partners/catalog";

export async function updateRetailPrice(productId: string, revision: number, cents: number) {
  const user = await requireUser();
  if (user.role !== "PARTNER") return false;
  try {
    await changeRetail(user.id, productId, revision, cents);
  } catch {
    return false;
  }
  for (const area of ["partner", "manager", "consultant"]) {
    revalidatePath("/" + area + "/products");
    revalidatePath("/" + area + "/sales");
  }
  revalidatePath("/admin/partner-catalog");
  revalidatePath("/partner/branding/preview");
  return true;
}

"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/current-user";
import { CatalogError, saveCatalog, type CatalogInput } from "@/lib/partners/catalog";

export async function updateCatalog(input: CatalogInput) {
  const user = await requireRole("COMPANY_ADMIN");
  try {
    await saveCatalog(user.id, input);
  } catch (error) {
    if (error instanceof CatalogError) return error.message;
    if (error instanceof Error && "code" in error) {
      if (error.code === "P2002") return "duplicate";
      if (error.code === "P2034") return "conflict";
    }
    return "failed";
  }
  revalidatePath("/admin/partner-catalog");
  for (const role of ["partner", "manager", "consultant"]) {
    revalidatePath("/" + role + "/sales");
    revalidatePath("/" + role + "/products");
  }
  return "saved";
}

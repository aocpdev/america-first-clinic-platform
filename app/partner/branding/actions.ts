"use server";
import { revalidatePath } from "next/cache";
import { requirePartner } from "@/lib/auth/current-user";
import { changeBrand } from "@/lib/partners/brand-settings";

export async function saveBrand(form: FormData) {
  const user = await requirePartner();
  if (user.role !== "PARTNER") return { status: "access" };
  try {
    const result = await changeBrand(user.id, form);
    revalidatePath("/partner", "layout");
    return result;
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    return {
      status: ["access", "conflict", "logo", "host", "palette", "assigned", "disabled"].includes(code)
        ? code
        : "failed",
    };
  }
}

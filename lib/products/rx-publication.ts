import { canAccessCompanyData, type Role } from "../auth/roles";

type Admin = {
  role: Role;
  status: string;
  isActive: boolean;
  companyId: string | null;
  company: { id: string; slug: string } | null;
};

// Resolve the RX tenant from the authenticated admin, never a company supplied by the form.
export function canPublishRx(user: Admin, slug = process.env.RX_COMPANY_SLUG) {
  return !!slug && canAccessCompanyData(user.role) && user.isActive && user.status === "ACTIVE"
    && !!user.company && user.company.id === user.companyId && user.company.slug === slug;
}

import type { Role } from "@/lib/auth/roles";

type Viewer = {
  companyId: string | null;
  role: Role;
  partnerProfile?: { id: string } | null;
  managerProfile?: { id: string } | null;
  groupLeaderProfile?: { id: string } | null;
  consultantProfile?: { id: string } | null;
};

// Orders and customers store their own assignment. Never infer historical
// permissions from a seller's current team. An empty IN also denies missing profiles.
export function assignedScope(user: Viewer) {
  const { companyId, role } = user;
  if (companyId) {
    if (role === "SUPER_ADMIN" || role === "COMPANY_ADMIN") return { companyId };
    if (role === "PARTNER" && user.partnerProfile?.id) return { companyId, partnerProfileId: user.partnerProfile.id };
    if (role === "MANAGER" && user.managerProfile?.id) return { companyId, managerProfileId: user.managerProfile.id };
    if (role === "GROUP_LEADER" && user.groupLeaderProfile?.id) return { companyId, groupLeaderProfileId: user.groupLeaderProfile.id };
    if (role === "CONSULTANT" && user.consultantProfile?.id) return { companyId, consultantProfileId: user.consultantProfile.id };
  }
  return { id: { in: [] as string[] } };
}

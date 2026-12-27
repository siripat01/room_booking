import type { PrismaClient } from "../../generated/prisma/client";

export const DEFAULT_ORGANIZATION_ID = "org_default";
export const DEFAULT_ORGANIZATION_SLUG = "default";
export const DEFAULT_ORGANIZATION_NAME = "RoomFlow";

export type TenantMembership = {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
};

export type TenantContext = {
  organizationId: string;
  membership: TenantMembership;
  isOrgAdmin: boolean;
};

export function membershipRoles(role: string | null | undefined): string[] {
  return (role ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isOrgAdminRole(role: string | null | undefined): boolean {
  return membershipRoles(role).some((value) => value === "owner" || value === "admin");
}

export function isTenantAdmin(userRole: string | null | undefined, membershipRole: string | null | undefined): boolean {
  return userRole === "adminRole" || isOrgAdminRole(membershipRole);
}

export function canCreateOrganization(
  userRole: string | null | undefined,
  membershipRoleList: Array<string | null | undefined>,
): boolean {
  if (userRole === "adminRole") return true;
  return membershipRoleList.some((role) => isOrgAdminRole(role));
}

export async function userCanCreateOrganization(
  prisma: PrismaClient,
  userId: string,
  userRole?: string | null,
): Promise<boolean> {
  if (userRole === "adminRole") return true;
  const memberships = await prisma.member.findMany({
    where: { userId },
    select: { role: true },
  });
  return canCreateOrganization(userRole, memberships.map((membership) => membership.role));
}

export function effectiveRole(userRole: string | null | undefined, isOrgAdmin: boolean): string {
  if (isOrgAdmin) return "adminRole";
  return userRole ?? "userRole";
}

export async function ensureDefaultOrganization(prisma: PrismaClient) {
  await prisma.organization.upsert({
    where: { id: DEFAULT_ORGANIZATION_ID },
    create: {
      id: DEFAULT_ORGANIZATION_ID,
      name: DEFAULT_ORGANIZATION_NAME,
      slug: DEFAULT_ORGANIZATION_SLUG,
    },
    update: {},
  });
}

export async function ensureMembership(
  prisma: PrismaClient,
  userId: string,
  organizationId = DEFAULT_ORGANIZATION_ID,
  role = "member",
) {
  await ensureDefaultOrganization(prisma);
  const existing = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
  });
  if (existing) return existing;
  return prisma.member.create({
    data: {
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role,
    },
  });
}

export async function resolveTenantContext(
  prisma: PrismaClient,
  userId: string,
  session: { id?: string; activeOrganizationId?: string | null },
  userRole?: string | null,
): Promise<TenantContext | null> {
  const memberships = await prisma.member.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  if (memberships.length === 0) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isSystem: true, role: true },
    });
    if (!user || user.isSystem) return null;
    const created = await ensureMembership(
      prisma,
      userId,
      DEFAULT_ORGANIZATION_ID,
      user.role === "adminRole" || userRole === "adminRole" ? "admin" : "member",
    );
    memberships.push(created);
  }

  const requested = session.activeOrganizationId;
  const membership =
    memberships.find((item) => item.organizationId === requested) ?? memberships[0];
  if (!membership) return null;

  if (session.id && session.activeOrganizationId !== membership.organizationId) {
    await prisma.session.updateMany({
      where: { id: session.id },
      data: { activeOrganizationId: membership.organizationId },
    });
  }

  return {
    organizationId: membership.organizationId,
    membership: {
      id: membership.id,
      organizationId: membership.organizationId,
      userId: membership.userId,
      role: membership.role,
    },
    isOrgAdmin: isTenantAdmin(userRole, membership.role),
  };
}

export function tenantNotFound(message = "Not found") {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 404;
  return error;
}

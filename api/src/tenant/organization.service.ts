import type { PrismaClient } from "../../generated/prisma/client";
import {
  DEFAULT_ORGANIZATION_ID,
  ensureDefaultOrganization,
  isOrgAdminRole,
  userCanCreateOrganization,
} from "./tenant";

export class OrganizationService {
  constructor(private readonly prisma: PrismaClient) {}

  async listForUser(userId: string) {
    const memberships = await this.prisma.member.findMany({
      where: { userId },
      include: {
        organization: { select: { id: true, name: true, slug: true, logo: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    return memberships.map((membership) => ({
      id: membership.organization.id,
      name: membership.organization.name,
      slug: membership.organization.slug,
      logo: membership.organization.logo,
      role: membership.role,
      membershipId: membership.id,
    }));
  }

  async getCurrent(userId: string, organizationId: string) {
    const membership = await this.prisma.member.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: {
        organization: { select: { id: true, name: true, slug: true, logo: true } },
      },
    });
    if (!membership) return null;
    return {
      id: membership.organization.id,
      name: membership.organization.name,
      slug: membership.organization.slug,
      logo: membership.organization.logo,
      role: membership.role,
      membershipId: membership.id,
      isOrgAdmin: isOrgAdminRole(membership.role),
    };
  }

  async listMembers(organizationId: string) {
    return this.prisma.member.findMany({
      where: { organizationId },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, role: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  canCreate(userId: string, userRole?: string | null) {
    return userCanCreateOrganization(this.prisma, userId, userRole);
  }

  async createOrganization(input: {
    name: string;
    slug: string;
    ownerUserId: string;
    sessionId?: string;
  }) {
    const slug = input.slug.trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new Error("Organization slug must be lowercase letters, numbers, and hyphens");
    }
    const existing = await this.prisma.organization.findUnique({ where: { slug } });
    if (existing) throw new Error("Organization slug is already taken");

    return this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          id: crypto.randomUUID(),
          name: input.name.trim(),
          slug,
        },
      });
      await tx.member.create({
        data: {
          id: crypto.randomUUID(),
          organizationId: organization.id,
          userId: input.ownerUserId,
          role: "owner",
        },
      });
      if (input.sessionId) {
        await tx.session.updateMany({
          where: { id: input.sessionId, userId: input.ownerUserId },
          data: { activeOrganizationId: organization.id },
        });
      }
      return organization;
    });
  }

  async addMember(organizationId: string, email: string, role: string) {
    if (!["owner", "admin", "member"].includes(role)) {
      throw new Error("Invalid organization role");
    }
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, isSystem: true },
    });
    if (!user || user.isSystem) throw new Error("User not found");
    const existing = await this.prisma.member.findUnique({
      where: { organizationId_userId: { organizationId, userId: user.id } },
    });
    if (existing) throw new Error("User is already a member of this organization");
    return this.prisma.member.create({
      data: {
        id: crypto.randomUUID(),
        organizationId,
        userId: user.id,
        role,
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, role: true } },
      },
    });
  }

  async setActive(userId: string, sessionId: string | undefined, organizationId: string) {
    const membership = await this.prisma.member.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { id: true, organizationId: true, role: true },
    });
    if (!membership) throw new Error("No organization membership");
    if (sessionId) {
      await this.prisma.session.updateMany({
        where: { id: sessionId, userId },
        data: { activeOrganizationId: organizationId },
      });
    }
    return this.getCurrent(userId, organizationId);
  }

  async ensureDefault() {
    await ensureDefaultOrganization(this.prisma);
    return DEFAULT_ORGANIZATION_ID;
  }
}

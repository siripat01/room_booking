import type { PrismaClient } from "../../generated/prisma/client";
import { DEFAULT_ORGANIZATION_ID, DEFAULT_ORGANIZATION_NAME, DEFAULT_ORGANIZATION_SLUG } from "../../src/tenant/tenant";

export { DEFAULT_ORGANIZATION_ID };

export async function ensureTestOrganization(prisma: PrismaClient) {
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

export async function ensureTestMember(
  prisma: PrismaClient,
  userId: string,
  role = "member",
  organizationId = DEFAULT_ORGANIZATION_ID,
) {
  await ensureTestOrganization(prisma);
  await prisma.member.upsert({
    where: { organizationId_userId: { organizationId, userId } },
    create: {
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role,
    },
    update: { role },
  });
}

export async function ensureTestMembers(
  prisma: PrismaClient,
  users: Array<{ id: string; role?: string }>,
  organizationId = DEFAULT_ORGANIZATION_ID,
) {
  await ensureTestOrganization(prisma);
  for (const user of users) {
    await ensureTestMember(
      prisma,
      user.id,
      user.role === "adminRole" ? "admin" : (user.role ?? "member"),
      organizationId,
    );
  }
}

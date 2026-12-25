import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { PrismaPg } from "@prisma/adapter-pg";
import Elysia from "elysia";
import { PrismaClient } from "../../generated/prisma/client";
import { OrganizationService } from "../../src/tenant/organization.service";
import { RoomService } from "../../src/room/room.service";
import { ensureTestOrganization } from "./tenant-fixture";

mock.module("../../src/middleware/auth.middleware", () => ({
  betterAuth: new Elysia({ name: "test-auth" }).macro({
    auth: {
      resolve({ request, status }) {
        const id = request.headers.get("x-test-user-id");
        if (!id) return status(401);
        const role = request.headers.get("x-test-user-role") ?? "userRole";
        const organizationId = request.headers.get("x-test-organization-id") ?? "";
        return {
          user: {
            id,
            role,
            name: "Organization Create Test User",
            email: `${id}@example.com`,
          },
          session: { id: `session-${id}` },
          organizationId,
          membership: {
            id: `mem-${id}`,
            organizationId,
            userId: id,
            role: request.headers.get("x-test-membership-role") ?? "member",
          },
          isOrgAdmin: request.headers.get("x-test-org-admin") === "true",
        };
      },
    },
  }),
}));

const connectionString = process.env.TEST_DATABASE_URL;
const integrationTest = connectionString ? test : test.skip;
const prisma = connectionString
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  : null;

const suffix = crypto.randomUUID();
const sourceOrgId = `org-create-source-${suffix}`;
const orgAdminId = `org-create-admin-${suffix}`;
const memberId = `org-create-member-${suffix}`;
const platformAdminId = `org-create-platform-${suffix}`;
const sourceRoomId = `org-create-room-${suffix}`;
const createdOrgIds: string[] = [];
let app: { handle(request: Request): Response | Promise<Response> };

function request(path: string, userId: string, role: string, init?: RequestInit) {
  return new Request(`http://roomflow.test${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-test-user-id": userId,
      "x-test-user-role": role,
      "x-test-organization-id": sourceOrgId,
      ...init?.headers,
    },
  });
}

beforeAll(async () => {
  if (!prisma) return;
  const { organizationRoutes } = await import("../../src/tenant/organization.route");
  app = new Elysia({ prefix: "/api" }).use(organizationRoutes);
  await ensureTestOrganization(prisma);
  await prisma.organization.create({
    data: { id: sourceOrgId, name: "Source Organization", slug: `source-${suffix}` },
  });
  await prisma.user.createMany({
    data: [
      { id: orgAdminId, name: "Org Admin", email: `${orgAdminId}@example.com`, role: "userRole" },
      { id: memberId, name: "Org Member", email: `${memberId}@example.com`, role: "userRole" },
      { id: platformAdminId, name: "Platform Admin", email: `${platformAdminId}@example.com`, role: "adminRole" },
    ],
  });
  await prisma.member.createMany({
    data: [
      { id: `mem-admin-${suffix}`, organizationId: sourceOrgId, userId: orgAdminId, role: "admin" },
      { id: `mem-member-${suffix}`, organizationId: sourceOrgId, userId: memberId, role: "member" },
      { id: `mem-platform-${suffix}`, organizationId: sourceOrgId, userId: platformAdminId, role: "member" },
    ],
  });
  await prisma.session.createMany({
    data: [
      {
        id: `session-${orgAdminId}`,
        userId: orgAdminId,
        token: `token-${orgAdminId}`,
        expiresAt: new Date(Date.now() + 60 * 60_000),
        activeOrganizationId: sourceOrgId,
      },
      {
        id: `session-${memberId}`,
        userId: memberId,
        token: `token-${memberId}`,
        expiresAt: new Date(Date.now() + 60 * 60_000),
        activeOrganizationId: sourceOrgId,
      },
      {
        id: `session-${platformAdminId}`,
        userId: platformAdminId,
        token: `token-${platformAdminId}`,
        expiresAt: new Date(Date.now() + 60 * 60_000),
        activeOrganizationId: sourceOrgId,
      },
    ],
  });
  await prisma.room.create({
    data: {
      id: sourceRoomId,
      organizationId: sourceOrgId,
      name: "Source Organization Room",
      floor: "S",
      capacity: 8,
      isActive: true,
    },
  });
});

afterAll(async () => {
  if (!prisma) return;
  await prisma.room.deleteMany({ where: { id: sourceRoomId } });
  if (createdOrgIds.length > 0) {
    await prisma.session.updateMany({
      where: { userId: { in: [orgAdminId, memberId, platformAdminId] } },
      data: { activeOrganizationId: sourceOrgId },
    });
    await prisma.member.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
  }
  await prisma.session.deleteMany({
    where: { userId: { in: [orgAdminId, memberId, platformAdminId] } },
  });
  await prisma.member.deleteMany({
    where: { userId: { in: [orgAdminId, memberId, platformAdminId] } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: [orgAdminId, memberId, platformAdminId] } },
  });
  await prisma.organization.deleteMany({ where: { id: sourceOrgId } });
  await prisma.$disconnect();
});

integrationTest("an organization admin can create another organization and becomes its owner", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  const response = await app.handle(request("/api/organizations", orgAdminId, "userRole", {
    method: "POST",
    body: JSON.stringify({ name: "Admin Created Org", slug: `admin-created-${suffix}` }),
  }));
  expect(response.status).toBe(200);
  const created = await response.json() as { id: string; slug: string };
  createdOrgIds.push(created.id);

  const membership = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId: created.id, userId: orgAdminId } },
  });
  expect(membership?.role).toBe("owner");

  const session = await prisma.session.findUnique({ where: { id: `session-${orgAdminId}` } });
  expect(session?.activeOrganizationId).toBe(created.id);

  const rooms = new RoomService(prisma);
  const createdRooms = await rooms.getRooms(created.id);
  expect(createdRooms.map(({ id }) => id)).not.toContain(sourceRoomId);
  expect(await rooms.getRoomById(sourceRoomId, created.id)).toBeNull();
  expect(await rooms.getRoomById(sourceRoomId, sourceOrgId)).toMatchObject({ id: sourceRoomId });

  const listed = await new OrganizationService(prisma).listForUser(orgAdminId);
  expect(listed.map(({ id }) => id)).toContain(created.id);
  expect(listed.find(({ id }) => id === sourceOrgId)?.role).toBe("admin");
});

integrationTest("a member who is not an organization admin cannot create an organization", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  const response = await app.handle(request("/api/organizations", memberId, "userRole", {
    method: "POST",
    body: JSON.stringify({ name: "Member Created Org", slug: `member-created-${suffix}` }),
  }));
  expect(response.status).toBe(403);
  const leaked = await prisma.organization.findUnique({ where: { slug: `member-created-${suffix}` } });
  expect(leaked).toBeNull();
});

integrationTest("a platform admin can still create an organization", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  const response = await app.handle(request("/api/organizations", platformAdminId, "adminRole", {
    method: "POST",
    body: JSON.stringify({ name: "Platform Created Org", slug: `platform-created-${suffix}` }),
  }));
  expect(response.status).toBe(200);
  const created = await response.json() as { id: string };
  createdOrgIds.push(created.id);
  const membership = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId: created.id, userId: platformAdminId } },
  });
  expect(membership?.role).toBe("owner");
});

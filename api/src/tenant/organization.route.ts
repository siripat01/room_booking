import Elysia, { t } from "elysia";
import prisma from "../../libs/db";
import { betterAuth } from "../middleware/auth.middleware";
import { OrganizationService } from "./organization.service";

const organizations = new OrganizationService(prisma);

export const organizationRoutes = new Elysia({ prefix: "/organizations" })
  .use(betterAuth)
  .get("/", ({ user }) => organizations.listForUser(user.id), { auth: true })
  .get("/current", async ({ user, organizationId, status }) => {
    const current = await organizations.getCurrent(user.id, organizationId);
    if (!current) return status(403, { error: "No active organization membership" });
    return current;
  }, { auth: true })
  .post("/active", async ({ user, session, body, status }) => {
    try {
      const current = await organizations.setActive(user.id, session?.id, body.organizationId);
      if (!current) return status(403, { error: "No organization membership" });
      return current;
    } catch (error) {
      return status(403, { error: error instanceof Error ? error.message : "Unable to switch organization" });
    }
  }, {
    auth: true,
    body: t.Object({ organizationId: t.String({ minLength: 1, maxLength: 80 }) }),
  })
  .post("/", async ({ user, session, body, status }) => {
    const allowed = await organizations.canCreate(user.id, user.role);
    if (!allowed) return status(403, { error: "Forbidden" });
    try {
      return await organizations.createOrganization({
        name: body.name,
        slug: body.slug,
        ownerUserId: user.id,
        sessionId: session?.id,
      });
    } catch (error) {
      return status(400, { error: error instanceof Error ? error.message : "Unable to create organization" });
    }
  }, {
    auth: true,
    body: t.Object({
      name: t.String({ minLength: 1, maxLength: 120 }),
      slug: t.String({ minLength: 1, maxLength: 60 }),
    }),
  })
  .get("/members", async ({ organizationId, isOrgAdmin, status }) => {
    if (!isOrgAdmin) return status(403, { error: "Forbidden" });
    return organizations.listMembers(organizationId);
  }, { auth: true })
  .post("/members", async ({ organizationId, isOrgAdmin, body, status }) => {
    if (!isOrgAdmin) return status(403, { error: "Forbidden" });
    try {
      return await organizations.addMember(organizationId, body.email, body.role ?? "member");
    } catch (error) {
      return status(400, { error: error instanceof Error ? error.message : "Unable to add member" });
    }
  }, {
    auth: true,
    body: t.Object({
      email: t.String({ minLength: 3, maxLength: 200 }),
      role: t.Optional(t.String()),
    }),
  });

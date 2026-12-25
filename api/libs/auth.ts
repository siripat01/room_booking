import { APIError, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import prisma from "./db";
import { admin, openAPI, organization } from "better-auth/plugins";
import { hashPassword, verifyPassword } from "../utils/password";
import { ac, teacherRole, userRole, adminRole } from "./permission";
import {
  DEFAULT_ORGANIZATION_ID,
  ensureMembership,
  userCanCreateOrganization,
} from "../src/tenant/tenant";

const isProd = process.env.NODE_ENV === "production";

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",

  trustedOrigins: [
    process.env.FRONTEND_URL || "http://localhost:3001",
  ],

  advanced: {
    useSecureCookies: isProd,
    defaultCookieAttributes: isProd
      ? { sameSite: "none", secure: true }
      : { sameSite: "lax", secure: false },
  },

  account: {
    skipStateCookieCheck: true,
  },

  basePath: "/api/auth",
  plugins: [
    openAPI(),
    admin({
      ac,
      roles: {
        userRole,
        teacherRole,
        adminRole,
      },
      adminRoles: ["adminRole"],
      defaultRole: "userRole",
    }),
    organization({
      allowUserToCreateOrganization: async (user) => {
        const record = user as { id: string; role?: string | null };
        return userCanCreateOrganization(prisma, record.id, record.role);
      },
      disableOrganizationDeletion: true,
      creatorRole: "owner",
      invitationExpiresIn: 60 * 60 * 24 * 7,
      sendInvitationEmail: async () => {
        // Invitation links are accepted in-app. Provider delivery stays behind
        // NOTIFICATIONS_DISABLED and is not required for membership.
      },
    }),
  ],

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 วัน
    updateAge: 60 * 60 * 24,     // อัปเดตทุก 24 ชม.
  },

  secret: process.env.BETTER_AUTH_SECRET as string,

  emailAndPassword: {
    enabled: true,
    password: {
      hash: hashPassword,
      verify: verifyPassword,
    },
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },
  user: {
    additionalFields: {
      plan: {
        type: "string",
        defaultValue: "FREE",
        fieldName: "plan",
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user: { email: string; [key: string]: unknown }) => {
          if (!user.email.endsWith("@kmitl.ac.th")) {
            throw new APIError("BAD_REQUEST", {
              message: "Only KMITL email accounts are allowed to sign up.",
            });
          }

          return { data: user };
        },
        after: async (user) => {
          if ((user as { isSystem?: boolean }).isSystem) return;
          const role = (user as { role?: string | null }).role === "adminRole" ? "admin" : "member";
          await ensureMembership(prisma, user.id, DEFAULT_ORGANIZATION_ID, role);
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const membership = await prisma.member.findFirst({
            where: { userId: session.userId },
            orderBy: { createdAt: "asc" },
            select: { organizationId: true },
          });
          return {
            data: {
              ...session,
              activeOrganizationId: membership?.organizationId ?? DEFAULT_ORGANIZATION_ID,
            },
          };
        },
      },
    },
  },
});

let _schema: ReturnType<typeof auth.api.generateOpenAPISchema>;
const getSchema = async () => (_schema ??= auth.api.generateOpenAPISchema());
export const OpenAPI = {
  getPaths: (prefix = "/api/auth") =>
    getSchema().then(({ paths }) => {
      const reference: typeof paths = Object.create(null);
      for (const path of Object.keys(paths)) {
        const key = prefix + path;
        reference[key] = paths[path];
        for (const method of Object.keys(paths[path])) {
          const operation = (reference[key] as any)[method];
          operation.tags = ["Better Auth"];
        }
      }
      return reference;
    }) as Promise<any>,
  components: getSchema().then(({ components }) => components) as Promise<any>,
} as const;

import { describe, expect, test } from "bun:test";
import {
  effectiveRole,
  isOrgAdminRole,
  isTenantAdmin,
  membershipRoles,
} from "../../../src/tenant/tenant";

describe("tenant authorization helpers", () => {
  test("treats organization owner and admin as org admins", () => {
    expect(isOrgAdminRole("owner")).toBe(true);
    expect(isOrgAdminRole("admin")).toBe(true);
    expect(isOrgAdminRole("admin,member")).toBe(true);
    expect(isOrgAdminRole("member")).toBe(false);
    expect(isOrgAdminRole(null)).toBe(false);
  });

  test("platform adminRole is a tenant admin even without org owner role", () => {
    expect(isTenantAdmin("adminRole", "member")).toBe(true);
    expect(isTenantAdmin("userRole", "admin")).toBe(true);
    expect(isTenantAdmin("userRole", "member")).toBe(false);
  });

  test("effectiveRole elevates organization admins for booking policy", () => {
    expect(effectiveRole("userRole", true)).toBe("adminRole");
    expect(effectiveRole("teacherRole", false)).toBe("teacherRole");
    expect(effectiveRole(undefined, false)).toBe("userRole");
  });

  test("membershipRoles splits Better Auth multi-role values", () => {
    expect(membershipRoles("owner, admin")).toEqual(["owner", "admin"]);
  });
});

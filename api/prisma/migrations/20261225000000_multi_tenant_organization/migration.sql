-- Multi-tenant organization isolation. Existing rows are backfilled into one
-- default organization so the current single-organization deployment keeps
-- working after this migration. Individual Stripe billing is unchanged.

CREATE TABLE "organization" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "logo" TEXT,
  "metadata" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "organization_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "organization_slug_key" ON "organization"("slug");

CREATE TABLE "member" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "member_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "member_organizationId_userId_key" ON "member"("organizationId", "userId");
CREATE INDEX "member_userId_idx" ON "member"("userId");

CREATE TABLE "invitation" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "role" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "inviterId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invitation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "invitation_organizationId_idx" ON "invitation"("organizationId");
CREATE INDEX "invitation_email_idx" ON "invitation"("email");

ALTER TABLE "session" ADD COLUMN "activeOrganizationId" TEXT;

INSERT INTO "organization" ("id", "name", "slug", "createdAt")
VALUES ('org_default', 'RoomFlow', 'default', CURRENT_TIMESTAMP);

INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
SELECT
  'mem_' || md5("id" || ':org_default'),
  'org_default',
  "id",
  CASE WHEN "role" = 'adminRole' THEN 'admin' ELSE 'member' END,
  CURRENT_TIMESTAMP
FROM "user";

UPDATE "session"
SET "activeOrganizationId" = 'org_default'
WHERE "userId" IN (SELECT "userId" FROM "member" WHERE "organizationId" = 'org_default');

ALTER TABLE "rooms" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "time_slots" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "room_closures" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "booking_series" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "bookings" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "booking_events" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "waitlist_entries" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "devices" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "audit_logs" ADD COLUMN "organization_id" TEXT;
ALTER TABLE "notification_jobs" ADD COLUMN "organization_id" TEXT;

UPDATE "rooms" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "time_slots" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "room_closures" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "booking_series" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "bookings" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "booking_events" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "waitlist_entries" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "devices" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL;
UPDATE "audit_logs" SET "organization_id" = 'org_default' WHERE "organization_id" IS NULL AND "target_type" <> 'JOB';
UPDATE "notification_jobs" nj
SET "organization_id" = COALESCE(
  (SELECT b."organization_id" FROM "bookings" b WHERE b."id" = nj."booking_id"),
  'org_default'
)
WHERE nj."organization_id" IS NULL;

ALTER TABLE "rooms" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "time_slots" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "room_closures" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "booking_series" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "bookings" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "booking_events" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "waitlist_entries" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "devices" ALTER COLUMN "organization_id" SET NOT NULL;

ALTER TABLE "member"
  ADD CONSTRAINT "member_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member"
  ADD CONSTRAINT "member_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitation"
  ADD CONSTRAINT "invitation_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitation"
  ADD CONSTRAINT "invitation_inviterId_fkey"
  FOREIGN KEY ("inviterId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rooms"
  ADD CONSTRAINT "rooms_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "time_slots"
  ADD CONSTRAINT "time_slots_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "room_closures"
  ADD CONSTRAINT "room_closures_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_series"
  ADD CONSTRAINT "booking_series_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_events"
  ADD CONSTRAINT "booking_events_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries"
  ADD CONSTRAINT "waitlist_entries_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "devices"
  ADD CONSTRAINT "devices_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_jobs"
  ADD CONSTRAINT "notification_jobs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "rooms_organization_id_idx" ON "rooms"("organization_id");
CREATE INDEX "time_slots_organization_id_idx" ON "time_slots"("organization_id");
CREATE INDEX "room_closures_organization_id_idx" ON "room_closures"("organization_id");
CREATE INDEX "booking_series_organization_id_idx" ON "booking_series"("organization_id");
CREATE INDEX "bookings_organization_id_idx" ON "bookings"("organization_id");
CREATE INDEX "booking_events_organization_id_idx" ON "booking_events"("organization_id");
CREATE INDEX "waitlist_entries_organization_id_idx" ON "waitlist_entries"("organization_id");
CREATE INDEX "devices_organization_id_idx" ON "devices"("organization_id");
CREATE INDEX "audit_logs_organization_id_created_at_idx" ON "audit_logs"("organization_id", "created_at");
CREATE INDEX "notification_jobs_organization_id_idx" ON "notification_jobs"("organization_id");

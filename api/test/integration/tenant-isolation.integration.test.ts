import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";
import { BookingPolicyService } from "../../src/booking/booking-policy.service";
import { BookingService } from "../../src/booking/booking.service";
import { DeviceService } from "../../src/device/device.service";
import { RoomService } from "../../src/room/room.service";
import { getBangkokDateTime } from "../../src/lib/bangkok-time";
import { ensureTestMembers, ensureTestOrganization } from "./tenant-fixture";

const connectionString = process.env.TEST_DATABASE_URL;
const integrationTest = connectionString ? test : test.skip;
const prisma = connectionString
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  : null;

const suffix = crypto.randomUUID();
const orgA = `org-a-${suffix}`;
const orgB = `org-b-${suffix}`;
const userA = `tenant-user-a-${suffix}`;
const userB = `tenant-user-b-${suffix}`;
const roomA = `tenant-room-a-${suffix}`;
const roomB = `tenant-room-b-${suffix}`;
let startTime = new Date(0);
let endTime = new Date(0);
const pairingSecret = "integration-test-pairing-secret-32-bytes";

beforeAll(async () => {
  if (!prisma) return;
  await ensureTestOrganization(prisma);
  await prisma.organization.createMany({
    data: [
      { id: orgA, name: "Tenant A", slug: `tenant-a-${suffix}` },
      { id: orgB, name: "Tenant B", slug: `tenant-b-${suffix}` },
    ],
  });
  await prisma.user.createMany({
    data: [
      { id: userA, name: "Tenant A User", email: `${userA}@example.com`, role: "userRole", plan: "PRO" },
      { id: userB, name: "Tenant B User", email: `${userB}@example.com`, role: "userRole", plan: "PRO" },
    ],
  });
  await ensureTestMembers(prisma, [{ id: userA }], orgA);
  await ensureTestMembers(prisma, [{ id: userB }], orgB);

  const candidate = new Date(Date.now() + 24 * 60 * 60_000);
  while (["SATURDAY", "SUNDAY"].includes(getBangkokDateTime(candidate).dayOfWeek)) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  const bangkok = getBangkokDateTime(candidate);
  startTime = new Date(`${bangkok.date}T10:00:00.000+07:00`);
  endTime = new Date(`${bangkok.date}T11:00:00.000+07:00`);
  const dayOfWeek = getBangkokDateTime(startTime).dayOfWeek;

  await prisma.room.createMany({
    data: [
      { id: roomA, organizationId: orgA, name: "Tenant A Room", floor: "A", capacity: 10, isActive: true },
      { id: roomB, organizationId: orgB, name: "Tenant B Room", floor: "B", capacity: 10, isActive: true },
    ],
  });
  await prisma.timeSlot.createMany({
    data: [roomA, roomB].flatMap((roomId) => ([{
      roomId,
      organizationId: roomId === roomA ? orgA : orgB,
      dayOfWeek,
      openTime: "08:00",
      closeTime: "18:00",
      isActive: true,
    }])),
  });
});

afterAll(async () => {
  if (!prisma) return;
  await prisma.booking.deleteMany({ where: { roomId: { in: [roomA, roomB] } } });
  await prisma.waitlistEntry.deleteMany({ where: { roomId: { in: [roomA, roomB] } } });
  await prisma.auditLog.deleteMany({ where: { roomId: { in: [roomA, roomB] } } });
  const devices = await prisma.device.findMany({
    where: { roomId: { in: [roomA, roomB] } },
    select: { id: true, walkInPrincipalId: true },
  });
  await prisma.device.deleteMany({ where: { id: { in: devices.map(({ id }) => id) } } });
  await prisma.user.deleteMany({
    where: { id: { in: [userA, userB, ...devices.map(({ walkInPrincipalId }) => walkInPrincipalId)] } },
  });
  await prisma.room.deleteMany({ where: { id: { in: [roomA, roomB] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  await prisma.$disconnect();
});

integrationTest("rooms and bookings stay inside the active organization", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  const rooms = new RoomService(prisma);
  const bookings = new BookingService(prisma);

  const orgARooms = await rooms.getRooms(orgA);
  expect(orgARooms.map(({ id }) => id)).toContain(roomA);
  expect(orgARooms.map(({ id }) => id)).not.toContain(roomB);
  expect(await rooms.getRoomById(roomB, orgA)).toBeNull();

  await expect(bookings.createBooking({
    userId: userA,
    roomId: roomB,
    organizationId: orgA,
    startTime,
    endTime,
    attendees: 2,
    purpose: "Cross-tenant booking",
    autoConfirm: true,
    userRole: "userRole",
  })).rejects.toMatchObject({ code: "ROOM_NOT_FOUND" });

  const created = await bookings.createBooking({
    userId: userA,
    roomId: roomA,
    organizationId: orgA,
    startTime,
    endTime,
    attendees: 2,
    purpose: "Same-tenant booking",
    autoConfirm: true,
    userRole: "userRole",
  });
  expect(created.organizationId).toBe(orgA);

  await expect(bookings.getBookingById(created.id, userA, "userRole", orgB)).rejects.toThrow("Booking not found");
  const listed = await bookings.getBookings(userA, "adminRole", { organizationId: orgB });
  expect(listed.bookings.map(({ id }) => id)).not.toContain(created.id);
  const sameTenant = await bookings.getBookings(userA, "adminRole", { organizationId: orgA });
  expect(sameTenant.bookings.map(({ id }) => id)).toContain(created.id);
});

integrationTest("booking policy rejects a room from another organization", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  await expect(new BookingPolicyService().validateCreate(prisma, {
    userId: userB,
    roomId: roomA,
    organizationId: orgB,
    startTime: new Date(startTime.getTime() + 2 * 60 * 60_000),
    endTime: new Date(endTime.getTime() + 2 * 60 * 60_000),
    attendees: 2,
    userRole: "userRole",
  })).rejects.toMatchObject({ code: "ROOM_NOT_FOUND" });
});

integrationTest("kiosk check-in rejects a QR from another organization", async () => {
  if (!prisma) throw new Error("TEST_DATABASE_URL is required");
  const bookings = new BookingService(prisma);
  const devices = new DeviceService(prisma, pairingSecret);
  const created = await bookings.createBooking({
    userId: userB,
    roomId: roomB,
    organizationId: orgB,
    startTime: new Date(startTime.getTime() + 3 * 60 * 60_000),
    endTime: new Date(endTime.getTime() + 3 * 60 * 60_000),
    attendees: 2,
    purpose: "Tenant B check-in",
    autoConfirm: true,
    userRole: "userRole",
  });
  const qr = await bookings.generateQr(
    created.id,
    userB,
    "userRole",
    new Date(startTime.getTime() + 3 * 60 * 60_000 - 5 * 60_000),
    undefined,
    orgB,
  );
  const kiosk = await devices.createDevice({
    name: "Tenant A Kiosk",
    roomId: roomA,
    organizationId: orgA,
  });
  const authenticated = await devices.authenticateDevice(kiosk.device.id, kiosk.deviceKey);
  if (!authenticated) throw new Error("Expected authenticated tenant A kiosk");
  await expect(devices.scanQr(
    authenticated,
    qr.qrToken,
    undefined,
    new Date(startTime.getTime() + 3 * 60 * 60_000 - 4 * 60_000),
  )).rejects.toMatchObject({ code: "INVALID_QR" });

  await expect(devices.getDeviceById(kiosk.device.id, new Date(), orgB)).resolves.toBeNull();
  await expect(devices.getDeviceById(kiosk.device.id, new Date(), orgA)).resolves.toMatchObject({ id: kiosk.device.id });
});

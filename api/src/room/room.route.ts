import Elysia, { t } from "elysia";
import { RoomService } from "./room.service";
import prisma from "../../libs/db";
import { betterAuth } from "../middleware/auth.middleware";
import { getBangkokDateTime } from "../lib/bangkok-time";
import { requestCorrelationId } from "../lib/request-correlation";

const roomService = new RoomService(prisma);

const roomRoutes = new Elysia()
    .use(betterAuth)

    // ── Public (any authenticated user) ──────────────────────────────────────
    .get("/rooms", ({ query, organizationId }) =>
        roomService.getRooms(organizationId, {
            date: query.date,
            startTime: query.startTime,
            endTime: query.endTime,
            capacity: query.capacity ? Number(query.capacity) : undefined,
            amenities: query.amenities ? query.amenities.split(",") : undefined,
            floor: query.floor,
        }), {
        auth: true,
        query: t.Object({
            date: t.Optional(t.String()),
            startTime: t.Optional(t.String()),
            endTime: t.Optional(t.String()),
            capacity: t.Optional(t.String()),
            amenities: t.Optional(t.String()),
            floor: t.Optional(t.String()),
        }),
    })
    .get("/rooms/:id", ({ params: { id }, organizationId }) => roomService.getRoomById(id, organizationId), { auth: true })
    .get("/rooms/:id/availability", ({ params: { id }, query, organizationId }) => {
        const date = query.date ?? getBangkokDateTime(new Date()).date;
        return roomService.getRoomAvailability(id, date, organizationId);
    }, {
        auth: true,
        query: t.Object({ date: t.Optional(t.String()) }),
    })
    .get("/rooms/:id/schedule", ({ params: { id }, organizationId }) => roomService.getRoomSchedule(id, organizationId), { auth: true })
    .get("/rooms/:id/time-slots", ({ params: { id }, organizationId }) => roomService.getTimeSlots(id, organizationId), { auth: true })
    .get("/rooms/:id/closures", ({ params: { id }, organizationId }) => roomService.getClosures(id, organizationId), { auth: true })
    .get("/rooms/:id/calendar", ({ params: { id }, query, organizationId }) =>
        roomService.getRoomCalendar(id, query.date ?? getBangkokDateTime(new Date()).date, organizationId), {
        auth: true,
        query: t.Object({ date: t.Optional(t.String()) }),
    })

    // ── Admin-only ────────────────────────────────────────────────────────────
    .guard({ auth: true }, (app) =>
        app
            .onBeforeHandle(({ user, isOrgAdmin, status }) => {
                if (user.role !== "adminRole" && !isOrgAdmin) return status(403);
            })
            .post("/rooms", ({ body, user, request, organizationId }) =>
                roomService.createRoom(
                    { ...body, organizationId, amenities: body.amenities ?? [], allowedRoles: body.allowedRoles ?? [], autoApprove: body.autoApprove ?? false },
                    { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                ), {
                body: t.Object({
                    name: t.String(),
                    description: t.Optional(t.String()),
                    capacity: t.Number(),
                    floor: t.String(),
                    amenities: t.Optional(t.Array(t.String())),
                    allowedRoles: t.Optional(t.Array(t.String())),
                    autoApprove: t.Optional(t.Boolean()),
                }),
            })
            .put("/rooms/:id", ({ params: { id }, body, user, request, organizationId }) => roomService.updateRoom(
                id,
                body,
                { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                organizationId,
            ), {
                body: t.Object({
                    name: t.Optional(t.String()),
                    description: t.Optional(t.String()),
                    capacity: t.Optional(t.Number()),
                    floor: t.Optional(t.String()),
                    amenities: t.Optional(t.Array(t.String())),
                    allowedRoles: t.Optional(t.Array(t.String())),
                    isActive: t.Optional(t.Boolean()),
                    autoApprove: t.Optional(t.Boolean()),
                }),
            })
            .delete("/rooms/:id", ({ params: { id }, user, request, organizationId }) => roomService.deleteRoom(
                id,
                { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                organizationId,
            ))
            .put("/rooms/:id/time-slots", ({ params: { id }, body, user, request, organizationId }) =>
                roomService.replaceTimeSlots(
                    id,
                    body.slots,
                    { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                    organizationId,
                ), {
                body: t.Object({
                    slots: t.Array(t.Object({
                        dayOfWeek: t.String(),
                        openTime: t.String(),
                        closeTime: t.String(),
                        isActive: t.Optional(t.Boolean()),
                    })),
                }),
            })
            .post("/rooms/:id/closures", ({ params: { id }, body, user, request, organizationId }) => roomService.createClosure(
                id,
                body,
                { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                organizationId,
            ), {
                body: t.Object({
                    date: t.String(),
                    reason: t.Optional(t.String()),
                    allDay: t.Optional(t.Boolean()),
                    startTime: t.Optional(t.String()),
                    endTime: t.Optional(t.String()),
                }),
            })
            .delete("/rooms/:id/closures/:cId", ({ params: { cId }, user, request, organizationId }) => roomService.deleteClosure(
                cId,
                { type: "ADMIN", id: user.id, correlationId: requestCorrelationId(request) },
                organizationId,
            ))
    )

export default roomRoutes;

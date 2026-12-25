import Elysia, { t } from "elysia";
import { betterAuth } from "../middleware/auth.middleware";
import { ReportService } from "./report.service";
import prisma from "../../libs/db";

const reportService = new ReportService(prisma);

const QUERY = t.Object({
    from: t.Optional(t.String()),
    to: t.Optional(t.String()),
    roomId: t.Optional(t.String()),
});

const reportRoutes = new Elysia({ prefix: "/reports" })
    .use(betterAuth)
    .guard({ auth: true }, (app) =>
        app
            .onBeforeHandle(({ user, isOrgAdmin, status }) => {
                if (user.role !== "adminRole" && !isOrgAdmin) return status(403);
            })
            .get("/dashboard", ({ organizationId }) => reportService.getDashboard(organizationId))
            .get("/overview", ({ query, organizationId }) =>
                reportService.getOverview(organizationId, query.from, query.to, query.roomId), { query: QUERY })
            .get("/rooms/usage", ({ query, organizationId }) =>
                reportService.getRoomUsage(organizationId, query.from, query.to, query.roomId), { query: QUERY })
            .get("/bookings-summary", ({ query, organizationId }) =>
                reportService.getBookingsSummary(organizationId, query.from, query.to, query.roomId), { query: QUERY })
            .get("/peak-hours", ({ query, organizationId }) =>
                reportService.getPeakHours(organizationId, query.from, query.to, query.roomId), { query: QUERY })
            .get("/users/active", ({ query, organizationId }) =>
                reportService.getActiveUsers(organizationId, query.from, query.to), {
                query: t.Object({ from: t.Optional(t.String()), to: t.Optional(t.String()) }),
            })
    );

export default reportRoutes;

import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  hasPermission,
  paginationSchema,
  type Paginated,
  type PortalNotification,
} from "@camera-ftp/shared";
import { z } from "zod";
import { notFound } from "../../common/errors";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { type AuthUser, CurrentUser, RequirePermissions } from "../identity/auth.decorators";
import { NotificationsService } from "./notifications.service";

const historySchema = paginationSchema.extend({
  clientId: z.uuid().optional(),
  event: z.string().max(60).optional(),
  status: z.enum(["PENDING", "SENT", "FAILED", "READ"]).optional(),
});

@ApiTags("Notifications")
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get("notifications")
  @ApiOperation({ summary: "Cloche : notifications du portail (client) ou de la console (HOMNET)" })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(paginationSchema)) q: z.output<typeof paginationSchema>,
  ): Promise<Paginated<PortalNotification> & { unread: number }> {
    if (user.role !== "CLIENT" && hasPermission(user.role, "notifications.console")) {
      return this.notifications.listConsole(q.page, q.limit);
    }
    return this.notifications.listPortal(user.id, q.page, q.limit);
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  async markRead(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    const staff = user.role !== "CLIENT" && hasPermission(user.role, "notifications.console");
    const ok = await this.notifications.markRead(id, { userId: user.id, staff });
    if (!ok) throw notFound("NOTIFICATION_NOT_FOUND", "Notification introuvable.");
  }

  @Get("admin/notifications/history")
  @RequirePermissions("notifications.console")
  @ApiOperation({ summary: "Historique des envois (date, destinataire masqué, objet, état)" })
  history(@Query(new ZodValidationPipe(historySchema)) q: z.output<typeof historySchema>) {
    return this.notifications.history(q);
  }
}

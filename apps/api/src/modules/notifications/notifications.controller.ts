import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  hasPermission,
  type NotificationListQuery,
  type NotificationsDeleted,
  notificationListQuerySchema,
  type NotificationsReadAll,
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
  @ApiOperation({
    summary: "Cloche et page Notifications : portail (client) ou console (HOMNET)",
    description: "`unread=true` : non lues seulement. `unread` (réponse) : total des non lues.",
  })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(notificationListQuerySchema)) q: NotificationListQuery,
  ): Promise<Paginated<PortalNotification> & { unread: number }> {
    if (isStaff(user)) return this.notifications.listConsole(q.page, q.limit, q.unread);
    return this.notifications.listPortal(user.id, q.page, q.limit, q.unread);
  }

  @Post("notifications/read-all")
  @HttpCode(200)
  @ApiOperation({ summary: "Tout marquer comme lu (portail : les siennes ; console : toutes)" })
  async markAllRead(@CurrentUser() user: AuthUser): Promise<NotificationsReadAll> {
    return {
      updated: await this.notifications.markAllRead({ userId: user.id, staff: isStaff(user) }),
    };
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  async markRead(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    const ok = await this.notifications.markRead(id, { userId: user.id, staff: isStaff(user) });
    if (!ok) throw notFound("NOTIFICATION_NOT_FOUND", "Notification introuvable.");
  }

  @Delete("notifications")
  @HttpCode(200)
  @ApiOperation({
    summary: "Tout supprimer (portail : les siennes ; console : toutes)",
    description: "Retire de la cloche et de la page ; l'historique des envois est conservé.",
  })
  async dismissAll(@CurrentUser() user: AuthUser): Promise<NotificationsDeleted> {
    return {
      deleted: await this.notifications.dismissAll({ userId: user.id, staff: isStaff(user) }),
    };
  }

  @Delete("notifications/:id")
  @HttpCode(204)
  @ApiOperation({ summary: "Supprime une notification de la cloche et de la page" })
  async dismiss(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    const ok = await this.notifications.dismiss(id, { userId: user.id, staff: isStaff(user) });
    if (!ok) throw notFound("NOTIFICATION_NOT_FOUND", "Notification introuvable.");
  }

  @Get("admin/notifications/history")
  @RequirePermissions("notifications.console")
  @ApiOperation({ summary: "Historique des envois (date, destinataire masqué, objet, état)" })
  history(@Query(new ZodValidationPipe(historySchema)) q: z.output<typeof historySchema>) {
    return this.notifications.history(q);
  }
}

/** Le support et les administrateurs voient la cloche de la console, les clients la leur. */
function isStaff(user: AuthUser): boolean {
  return user.role !== "CLIENT" && hasPermission(user.role, "notifications.console");
}

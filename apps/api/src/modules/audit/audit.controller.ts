import { Controller, Get, Header, Query, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { type AuditLogEntry, auditQuerySchema, type Paginated } from "@camera-ftp/shared";
import type { Response } from "express";
import type { z } from "zod";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import {
  actorOf,
  type AuthUser,
  CurrentUser,
  RequirePermissions,
} from "../identity/auth.decorators";
import { AuditService } from "./audit.service";

type AuditQueryOut = z.output<typeof auditQuerySchema>;

@ApiTags("Journal d'audit")
@Controller("admin/audit")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions("audit.read")
  @ApiOperation({ summary: "Journal d'audit filtré et paginé (lecture seule)" })
  search(
    @Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQueryOut,
  ): Promise<Paginated<AuditLogEntry>> {
    return this.audit.search(query);
  }

  @Get("actors")
  @RequirePermissions("audit.read")
  actors(): Promise<{ id: string; label: string }[]> {
    return this.audit.listActors();
  }

  @Get("export.csv")
  @RequirePermissions("audit.export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @ApiOperation({ summary: "Export CSV du journal (l'export est lui-même audité)" })
  async export(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQueryOut,
    @ReqMeta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.audit.exportCsv(query);
    await this.audit.record({
      action: "audit.exported",
      actor: actorOf(user),
      meta,
      metadata: {
        filters: { ...query, from: query.from?.toISOString(), to: query.to?.toISOString() },
      },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Disposition", `attachment; filename="journal-audit-${stamp}.csv"`);
    res.send(csv);
  }
}

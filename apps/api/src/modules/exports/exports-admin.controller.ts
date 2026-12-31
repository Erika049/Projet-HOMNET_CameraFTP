import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiOperation, ApiParam, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import {
  type AdminExportCreateInput,
  adminExportCreateSchema,
  type DownloadLink,
} from "@camera-ftp/shared";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { ExportsAdminService } from "./exports-admin.service";

@ApiTags("admin/console")
@Controller("admin/requests/exports")
export class ExportsAdminController {
  constructor(private readonly exports: ExportsAdminService) {}

  @Post()
  @HttpCode(201)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Crée un export pour un client, validé d'office (PC-9)" })
  @ApiUnprocessableEntityResponse({ description: "Hors fenêtre d'export ou sans image." })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(adminExportCreateSchema)) body: AdminExportCreateInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ id: string }> {
    return this.exports.create(user, body, meta);
  }

  @Get(":id/download")
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Lien de téléchargement signé d'une archive prête" })
  @ApiParam({ name: "id", format: "uuid" })
  download(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<DownloadLink> {
    return this.exports.downloadLink(user, id, meta);
  }
}

import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import {
  createAdminExportSchema,
  type AdminExportResult,
  type CreateAdminExportInput,
  type DownloadLink,
} from "@camera-ftp/shared";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { AdminExportsService } from "./exports.service";

@ApiTags("admin/exports")
@Controller("admin/exports")
export class AdminExportsController {
  constructor(private readonly exports: AdminExportsService) {}

  @Post()
  @HttpCode(201)
  @RequirePermissions("exports.validate")
  @ApiOperation({
    summary: "Initier un export d'archive pour le compte d'un client (CON-05)",
  })
  @ApiOkResponse({ description: "Export enregistré et envoyé en file de préparation." })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createAdminExportSchema)) body: CreateAdminExportInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminExportResult> {
    return this.exports.create(user, body, meta);
  }

  @Get(":id/download")
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Lien signé de courte durée vers une archive prête (CON-05)" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "URL pré-signée MinIO valable une heure." })
  download(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<DownloadLink> {
    return this.exports.downloadLink(user, id, meta);
  }
}

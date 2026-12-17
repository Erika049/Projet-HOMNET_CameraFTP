import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  archiveVisibilityActionSchema,
  folderPurgeSchema,
  RETENTION_STAGES,
  ARCHIVE_VISIBILITIES,
  type ArchiveFolder,
  type ArchiveFolderPage,
  type ArchiveVisibilityActionInput,
  type FolderDeletionCheck,
  type FolderPurgeInput,
} from "@camera-ftp/shared";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { FolderPurgeService } from "./folder-purge.service";
import { RetentionAdminService } from "./retention.service";

const folderQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  clientId: z.string().uuid().optional(),
  cameraId: z.string().uuid().optional(),
  stage: z.enum(RETENTION_STAGES).optional(),
  visibility: z.enum(ARCHIVE_VISIBILITIES).optional(),
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
});

@ApiTags("admin/archives")
@Controller("admin/archives")
export class RetentionAdminController {
  constructor(
    private readonly retention: RetentionAdminService,
    private readonly purge: FolderPurgeService,
  ) {}

  @Get("folders")
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Console d'archivage : dossiers par caméra et par jour (J0)" })
  @ApiOkResponse({ description: "Page de dossiers avec leur étape de conservation." })
  folders(
    @Query(new ZodValidationPipe(folderQuerySchema))
    query: z.output<typeof folderQuerySchema>,
  ): Promise<ArchiveFolderPage> {
    return this.retention.listFolders(query);
  }

  @Patch("folders/:id/visibility")
  @HttpCode(200)
  @RequirePermissions("archives.manage")
  @ApiOperation({ summary: "Masquer, archiver, réafficher ou restaurer un dossier" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Dossier mis à jour." })
  @ApiUnprocessableEntityResponse({ description: "Action impossible pour cet état." })
  setVisibility(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(archiveVisibilityActionSchema))
    body: ArchiveVisibilityActionInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ArchiveFolder> {
    return this.retention.setVisibility(user, id, body.action, meta);
  }

  @Get("folders/:id/deletion-check")
  @RequirePermissions("clients.read")
  @ApiOperation({
    summary: "Contrôle préalable à la suppression définitive (exports, preuves, conservation)",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Blocages éventuels et impact de la suppression." })
  deletionCheck(@Param("id", ParseUUIDPipe) id: string): Promise<FolderDeletionCheck> {
    return this.purge.check(id);
  }

  @Post("folders/:id/purge")
  @HttpCode(200)
  @RequirePermissions("archives.manage")
  @ApiOperation({
    summary: "Suppression définitive d'un dossier : images et objets MinIO effacés (CON-04, §10.7)",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Dossier supprimé et marqué DELETED." })
  @ApiUnprocessableEntityResponse({
    description: "Export en cours, protection active ou conservation non échue sans motif.",
  })
  purgeFolder(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(folderPurgeSchema)) body: FolderPurgeInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ArchiveFolder> {
    return this.purge.purge(user, id, body.overrideReason, meta);
  }
}

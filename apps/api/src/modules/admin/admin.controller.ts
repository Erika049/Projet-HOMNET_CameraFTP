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
  demandeActionSchema,
  interruptionQuerySchema,
  DEMANDE_KINDS,
  evidenceLiftSchema,
  evidenceRenewSchema,
  evidenceValidateSchema,
  settingUpdateSchema,
  type CameraInterruptionPage,
  type ClientStorageSummary,
  type DashboardResponse,
  type DemandeActionInput,
  type DemandeKind,
  type DemandePage,
  type DemandeQuery,
  type EvidenceLiftInput,
  type EvidenceRenewInput,
  type EvidenceValidateInput,
  type GlobalSearchResults,
  type SettingItem,
  type SupervisionResponse,
} from "@camera-ftp/shared";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { AdminConsoleService } from "./admin.service";
import { AdminSearchService } from "./search.service";

const demandeQuerySchema = z.object({
  kind: z.enum(DEMANDE_KINDS).optional(),
  status: z.string().trim().max(30).optional(),
  tab: z.enum(["pending", "ongoing", "history"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});

@ApiTags("admin/console")
@Controller("admin")
export class AdminConsoleController {
  constructor(
    private readonly console: AdminConsoleService,
    private readonly search: AdminSearchService,
  ) {}

  @Get("dashboard")
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Indicateurs de la page Tableau de bord" })
  @ApiOkResponse({ description: "Agrégats clients, caméras, images, stockage et files." })
  dashboard(): Promise<DashboardResponse> {
    return this.console.dashboard();
  }

  @Get("supervision")
  @RequirePermissions("cameras.read")
  @ApiOperation({ summary: "Supervision plateforme : flux, rejets, files, services, incidents" })
  @ApiOkResponse({ description: "Métriques temps réel et état des services." })
  supervision(): Promise<SupervisionResponse> {
    return this.console.supervision();
  }

  @Get("search")
  @RequirePermissions("clients.read")
  @ApiOperation({
    summary: "Recherche globale : clients, caméras, dossiers, demandes et vidéos (ADM-03)",
  })
  @ApiOkResponse({ description: "Résultats groupés, filtrés selon les droits de l'utilisateur." })
  globalSearch(
    @CurrentUser() user: AuthUser,
    @Query("q") q?: string,
  ): Promise<GlobalSearchResults> {
    return this.search.search(user, q ?? "");
  }

  @Get("clients/:id/storage")
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Volumes conservés d'un client pour sa fiche (ADM-03)" })
  @ApiParam({ name: "id", format: "uuid" })
  clientStorage(@Param("id", ParseUUIDPipe) id: string): Promise<ClientStorageSummary> {
    return this.search.clientStorage(id);
  }

  @Get("requests")
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Demandes à traiter : exports d'archives et protections des preuves" })
  requests(
    @Query(new ZodValidationPipe(demandeQuerySchema)) query: z.output<typeof demandeQuerySchema>,
  ): Promise<DemandePage> {
    return this.console.requests(query as DemandeQuery);
  }

  @Post("requests/exports/:id/approve")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Approuve une demande d'export d'archive" })
  @ApiParam({ name: "id", format: "uuid" })
  approveExport(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.reviewExport(user, id, "APPROVED", null, meta);
  }

  @Post("requests/exports/:id/reject")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Rejette une demande d'export d'archive" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiUnprocessableEntityResponse({ description: "Motif de refus requis." })
  rejectExport(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(demandeActionSchema)) body: DemandeActionInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.reviewExport(user, id, "REJECTED", body.reason ?? null, meta);
  }

  @Post("requests/evidence/:id/validate")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({
    summary: "Valide une demande de protection des preuves avec sa durée (CON-06)",
  })
  @ApiParam({ name: "id", format: "uuid" })
  validateEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceValidateSchema)) body: EvidenceValidateInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.reviewEvidence(user, id, "ACTIVE", body.reason ?? null, meta, {
      protectedDays: body.protectedDays,
      isPaid: body.isPaid,
    });
  }

  @Post("requests/evidence/:id/reject")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Rejette une demande de protection des preuves" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiUnprocessableEntityResponse({ description: "Motif de refus requis." })
  rejectEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(demandeActionSchema)) body: DemandeActionInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.reviewEvidence(user, id, "REJECTED", body.reason ?? null, meta);
  }

  @Get("supervision/interruptions")
  @RequirePermissions("cameras.read")
  @ApiOperation({ summary: "Historique des interruptions des caméras (CAM-08, §11.4)" })
  @ApiOkResponse({ description: "Interruptions, de la plus récente à la plus ancienne." })
  interruptions(
    @Query(new ZodValidationPipe(interruptionQuerySchema))
    query: z.output<typeof interruptionQuerySchema>,
  ): Promise<CameraInterruptionPage> {
    return this.console.interruptions(query);
  }

  @Post("requests/evidence/:id/renew")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Accorde un renouvellement de protection des preuves (CON-06)" })
  @ApiParam({ name: "id", format: "uuid" })
  renewEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceRenewSchema)) body: EvidenceRenewInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.renewEvidence(user, id, body.protectedDays, meta);
  }

  @Post("requests/evidence/:id/lift")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Lève une protection des preuves active (CON-06)" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiUnprocessableEntityResponse({ description: "Motif de levée requis." })
  liftEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceLiftSchema)) body: EvidenceLiftInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.liftEvidence(user, id, body.reason, meta);
  }

  @Post("supervision/incidents/:cameraId/notify")
  @HttpCode(200)
  @RequirePermissions("cameras.manage")
  @ApiOperation({ summary: "Prévient le client qu'une de ses caméras est hors ligne" })
  @ApiParam({ name: "cameraId", format: "uuid" })
  notifyIncident(
    @CurrentUser() user: AuthUser,
    @Param("cameraId", ParseUUIDPipe) cameraId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.console.notifyIncident(user, cameraId, meta);
  }

  @Get("settings")
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Paramètres globaux modifiables sans redéploiement" })
  @ApiOkResponse({ description: "Liste des paramètres." })
  settings(): Promise<SettingItem[]> {
    return this.console.listSettings();
  }

  @Patch("settings/:key")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Met à jour un paramètre global" })
  @ApiParam({ name: "key" })
  updateSetting(
    @CurrentUser() user: AuthUser,
    @Param("key") key: string,
    @Body(new ZodValidationPipe(settingUpdateSchema)) body: { value: unknown },
    @ReqMeta() meta: RequestMeta,
  ): Promise<SettingItem> {
    return this.console.updateSetting(user, key, body.value, meta);
  }
}

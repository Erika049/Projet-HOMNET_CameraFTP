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
  evidenceReasonSchema,
  evidenceRenewalSchema,
  evidenceValidateSchema,
  globalSearchQuerySchema,
  incidentQuerySchema,
  type IncidentPage,
  type GlobalSearchResult,
  interruptionQuerySchema,
  DEMANDE_KINDS,
  demandeSortSchema,
  settingUpdateSchema,
  type CameraInterruptionPage,
  type DashboardResponse,
  type DemandeActionInput,
  type DemandeKind,
  type DemandePage,
  type DemandeQuery,
  type SettingItem,
  type SupervisionResponse,
} from "@camera-ftp/shared";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { AdminConsoleService } from "./admin.service";
import { EvidenceProtectionService } from "./evidence-protection.service";
import { GlobalSearchService } from "./global-search.service";
import { IncidentsService } from "./incidents.service";

const demandeQuerySchema = demandeSortSchema.extend({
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
    private readonly evidence: EvidenceProtectionService,
    private readonly globalSearch: GlobalSearchService,
    private readonly incidents: IncidentsService,
  ) {}

  @Get("search")
  @RequirePermissions("clients.read")
  @ApiOperation({
    summary:
      "Recherche rapide : clients, caméras, dossiers, images, vidéos et demandes, selon les droits du profil",
  })
  search(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(globalSearchQuerySchema))
    query: z.output<typeof globalSearchQuerySchema>,
  ): Promise<GlobalSearchResult> {
    return this.globalSearch.search(user, query.q);
  }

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

  // Protection des preuves (§12.3, CON-06, PC-8) : décisions réservées à exports.validate.

  @Post("requests/evidence/:id/validate")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({
    summary: "Valide une protection des preuves : durée, paiement reçu ou protection provisoire",
  })
  @ApiParam({ name: "id", format: "uuid" })
  async validateEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceValidateSchema))
    body: z.output<typeof evidenceValidateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.validate(user, id, body, meta);
  }

  @Post("requests/evidence/:id/reject")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Rejette une demande de protection des preuves (motif requis)" })
  @ApiParam({ name: "id", format: "uuid" })
  async rejectEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceReasonSchema)) body: z.output<typeof evidenceReasonSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.reject(user, id, body.reason, meta);
  }

  @Post("requests/evidence/:id/renewal/approve")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Accepte le renouvellement demandé par le client, avec une durée" })
  @ApiParam({ name: "id", format: "uuid" })
  async approveEvidenceRenewal(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceRenewalSchema))
    body: z.output<typeof evidenceRenewalSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.approveRenewal(user, id, body.durationDays, meta);
  }

  @Post("requests/evidence/:id/renewal/reject")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Refuse le renouvellement demandé (motif requis)" })
  @ApiParam({ name: "id", format: "uuid" })
  async rejectEvidenceRenewal(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceReasonSchema)) body: z.output<typeof evidenceReasonSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.rejectRenewal(user, id, body.reason, meta);
  }

  @Post("requests/evidence/:id/paid")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Enregistre le paiement d'une protection provisoire" })
  @ApiParam({ name: "id", format: "uuid" })
  async markEvidencePaid(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.markPaid(user, id, meta);
  }

  @Post("requests/evidence/:id/lift")
  @HttpCode(200)
  @RequirePermissions("exports.validate")
  @ApiOperation({ summary: "Lève une protection en vigueur (motif requis)" })
  @ApiParam({ name: "id", format: "uuid" })
  async liftEvidence(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(evidenceReasonSchema)) body: z.output<typeof evidenceReasonSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.evidence.lift(user, id, body.reason, meta);
  }

  @Get("supervision/incidents")
  @RequirePermissions("cameras.read")
  @ApiOperation({
    summary:
      "Journal des incidents (ADM-04, §11.5) : fichiers refusés, échecs vidéo, exports, archivage, notifications",
  })
  incidentJournal(
    @Query(new ZodValidationPipe(incidentQuerySchema)) query: z.output<typeof incidentQuerySchema>,
  ): Promise<IncidentPage> {
    return this.incidents.list(query);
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

import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  planCreateSchema,
  planUpdateSchema,
  type PlanCreateInput,
  type PlanSummary,
  type PlanUpdateInput,
  type QuotaReport,
} from "@camera-ftp/shared";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { SubscriptionsAdminService } from "./subscriptions.service";
import { QuotasService } from "./quotas.service";

@ApiTags("admin/plans")
@Controller("admin/plans")
export class SubscriptionsAdminController {
  constructor(private readonly subscriptions: SubscriptionsAdminService) {}

  @Get()
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Offres commerciales avec le nombre de clients rattachés" })
  @ApiOkResponse({ description: "Liste des offres." })
  list(): Promise<PlanSummary[]> {
    return this.subscriptions.listPlans();
  }

  @Post()
  @HttpCode(201)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Crée une offre" })
  @ApiOkResponse({ description: "Offre créée." })
  @ApiUnprocessableEntityResponse({ description: "Données invalides ou code déjà utilisé." })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(planCreateSchema)) body: PlanCreateInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PlanSummary> {
    return this.subscriptions.createPlan(user, body, meta);
  }

  @Post(":id/duplicate")
  @HttpCode(201)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Duplique une offre (copie inactive)" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Copie créée." })
  duplicate(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PlanSummary> {
    return this.subscriptions.duplicatePlan(user, id, meta);
  }

  @Patch(":id")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Modifie les valeurs paramétrables d'une offre" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Offre mise à jour." })
  @ApiUnprocessableEntityResponse({ description: "Valeurs invalides." })
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(planUpdateSchema)) body: PlanUpdateInput,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PlanSummary> {
    return this.subscriptions.updatePlan(user, id, body, meta);
  }
}

@ApiTags("admin/quotas")
@Controller("admin/quotas")
export class QuotasController {
  constructor(private readonly quotas: QuotasService) {}

  @Get("exceedances")
  @RequirePermissions("clients.read")
  @ApiOperation({
    summary: "Dépassements de quotas constatés sur les abonnements actifs (ABO-03, §13.4)",
  })
  @ApiOkResponse({ description: "Liste des dépassements par client et métrique." })
  exceedances(): Promise<QuotaReport> {
    return this.quotas.report();
  }
}

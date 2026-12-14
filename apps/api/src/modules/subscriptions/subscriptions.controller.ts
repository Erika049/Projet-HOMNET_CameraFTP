import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  planUpdateSchema,
  type PlanSummary,
  type PlanUpdateInput,
} from "@camera-ftp/shared";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { CurrentUser, RequirePermissions, type AuthUser } from "../identity/auth.decorators";
import { SubscriptionsAdminService } from "./subscriptions.service";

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

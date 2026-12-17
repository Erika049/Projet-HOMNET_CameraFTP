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
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  adminPasswordResetSchema,
  type AdminPasswordResetResult,
  type AuditLogEntry,
  type ClientCreated,
  clientCreateSchema,
  type ClientDetail,
  clientDisableSchema,
  clientListQuerySchema,
  type ClientSummary,
  clientUpdateSchema,
  type MyAccount,
  type Paginated,
  subscriptionAssignSchema,
  subscriptionActionSchema,
  subscriptionChangeSchema,
  subscriptionRenewSchema,
  terminationSchema,
} from "@camera-ftp/shared";
import type { z } from "zod";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import {
  actorOf,
  type AuthUser,
  CurrentUser,
  RequirePermissions,
} from "../identity/auth.decorators";
import { ClientSubscriptionsService } from "../subscriptions/client-subscriptions.service";
import { ClientsService } from "./clients.service";

@ApiTags("Clients (console HOMNET)")
@Controller("admin/clients")
export class ClientsAdminController {
  constructor(
    private readonly clients: ClientsService,
    private readonly subscriptions: ClientSubscriptionsService,
  ) {}

  @Get()
  @RequirePermissions("clients.read")
  @ApiOperation({ summary: "Liste paginée des clients (recherche par nom, code, login, contact)" })
  list(
    @Query(new ZodValidationPipe(clientListQuerySchema)) q: z.output<typeof clientListQuerySchema>,
  ): Promise<Paginated<ClientSummary>> {
    return this.clients.list(q);
  }

  @Post()
  @RequirePermissions("clients.create")
  @ApiOperation({
    summary: "Crée un client, son espace isolé et son compte ; envoie le lien d'activation",
  })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(clientCreateSchema)) body: z.output<typeof clientCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientCreated> {
    return this.clients.create(user, body, meta);
  }

  @Get(":id")
  @RequirePermissions("clients.read")
  detail(@Param("id", ParseUUIDPipe) id: string): Promise<ClientDetail> {
    return this.clients.detail(id);
  }

  @Get(":id/activity")
  @RequirePermissions("clients.read", "audit.read")
  @ApiOperation({ summary: "Activité récente du client (extrait du journal d'audit)" })
  activity(@Param("id", ParseUUIDPipe) id: string): Promise<AuditLogEntry[]> {
    return this.clients.activity(id);
  }

  @Patch(":id")
  @RequirePermissions("clients.update")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(clientUpdateSchema)) body: z.output<typeof clientUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    return this.clients.update(user, id, body, meta);
  }

  @Post(":id/disable")
  @HttpCode(200)
  @RequirePermissions("clients.disable")
  @ApiOperation({
    summary: "Désactive : portail et transferts bloqués, sessions fermées, données conservées",
  })
  disable(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(clientDisableSchema)) body: z.output<typeof clientDisableSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.disable(user, id, body.reason, meta);
  }

  @Post(":id/reactivate")
  @HttpCode(200)
  @RequirePermissions("clients.disable")
  @ApiOperation({
    summary: "Réactive sans perte de données ; ne rétablit pas un abonnement expiré",
  })
  reactivate(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.reactivate(user, id, meta);
  }

  @Post(":id/password-reset")
  @HttpCode(200)
  @RequirePermissions("clients.reset_credentials")
  @ApiOperation({ summary: "Réinitialisation par HOMNET : lien 30 min ou mot de passe temporaire" })
  resetPassword(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminPasswordResetSchema))
    body: z.output<typeof adminPasswordResetSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminPasswordResetResult> {
    return this.clients.resetCredentials(user, id, body, meta);
  }

  @Post(":id/activation/resend")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  resendActivation(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.resendActivation(user, id, meta);
  }

  @Post(":id/termination")
  @HttpCode(200)
  @RequirePermissions("clients.terminate")
  @ApiOperation({
    summary:
      "Résiliation : accès maintenu 30 jours, puis fermeture et fenêtre d'export de 30 jours",
  })
  terminate(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(terminationSchema)) body: z.output<typeof terminationSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    return this.clients.requestTermination(actorOf(user), id, body.reason, meta);
  }

  @Post(":id/termination/cancel")
  @HttpCode(200)
  @RequirePermissions("clients.terminate")
  cancelTermination(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    return this.clients.cancelTermination(actorOf(user), id, meta);
  }

  // Abonnement (§13.2, §13.3) : chaque opération renvoie la fiche à jour.

  @Post(":id/subscription")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  @ApiOperation({ summary: "Attribue une offre à un client qui n'a pas d'abonnement" })
  async assignSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(subscriptionAssignSchema))
    body: z.output<typeof subscriptionAssignSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    const { planId, ...terms } = body;
    await this.subscriptions.assign(user, id, planId, terms, meta);
    return this.clients.detail(id);
  }

  @Post(":id/subscription/renew")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  @ApiOperation({
    summary:
      "Renouvelle l'abonnement : prolonge la même offre avant l'échéance, ou ouvre une nouvelle période (même offre ou autre) après",
  })
  async renewSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(subscriptionRenewSchema))
    body: z.output<typeof subscriptionRenewSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    const { planId, ...terms } = body;
    await this.subscriptions.renew(user, id, planId, terms, meta);
    return this.clients.detail(id);
  }

  @Post(":id/subscription/change")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  @ApiOperation({ summary: "Change d'offre en cours de période (effet immédiat, motif requis)" })
  async changeSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(subscriptionChangeSchema))
    body: z.output<typeof subscriptionChangeSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    await this.subscriptions.change(user, id, body.planId, body.reason, body.priceAmount, meta);
    return this.clients.detail(id);
  }

  @Post(":id/subscription/suspend")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  @ApiOperation({ summary: "Suspend l'abonnement : les droits de l'offre sont coupés" })
  async suspendSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(subscriptionActionSchema))
    body: z.output<typeof subscriptionActionSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    await this.subscriptions.setStatus(user, id, "suspend", body.reason, meta);
    return this.clients.detail(id);
  }

  @Post(":id/subscription/reactivate")
  @HttpCode(200)
  @RequirePermissions("clients.update")
  @ApiOperation({ summary: "Réactive un abonnement suspendu" })
  async reactivateSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(subscriptionActionSchema))
    body: z.output<typeof subscriptionActionSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ClientDetail> {
    await this.subscriptions.setStatus(user, id, "reactivate", body.reason, meta);
    return this.clients.detail(id);
  }
}

/** Compte du client connecté (portail) : résiliation et annulation en libre-service. */
@ApiTags("Mon compte (portail client)")
@Controller("account")
@RequirePermissions("portal.access")
export class AccountController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  me(@CurrentUser() user: AuthUser): Promise<MyAccount> {
    return this.clients.myAccount(user);
  }

  @Post("termination")
  @HttpCode(200)
  async terminate(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(terminationSchema)) body: z.output<typeof terminationSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MyAccount> {
    await this.clients.requestTermination(actorOf(user), user.clientId ?? "", body.reason, meta);
    return this.clients.myAccount(user);
  }

  @Post("termination/cancel")
  @HttpCode(200)
  async cancel(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<MyAccount> {
    await this.clients.cancelTermination(actorOf(user), user.clientId ?? "", meta);
    return this.clients.myAccount(user);
  }
}

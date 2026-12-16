import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import {
  portalEvidenceProtectionRequestSchema,
  portalExportRequestSchema,
  portalImageDownloadSchema,
  portalImageQuerySchema,
  type PortalArchiveRequestInput,
  type PortalDownloadLink,
  type PortalEvidenceProtection,
  type PortalExportRequest,
  type PortalImagePage,
  type PortalImageQueryOutput,
  type PortalOffer,
  type PortalProfile,
  type PortalSummary,
} from "@camera-ftp/shared";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type { z } from "zod";
import { forbidden } from "../../common/errors";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { type AuthUser, CurrentUser, RequirePermissions } from "../identity/auth.decorators";
import { PortalService } from "./portal.service";

@ApiTags("Portail client")
@ApiCookieAuth("cftp_at")
@Controller("portal")
@RequirePermissions("portal.access")
export class PortalController {
  constructor(private readonly service: PortalService) {}

  @Get("profile")
  @ApiOperation({ summary: "Profil du client connecté" })
  profile(@CurrentUser() user: AuthUser): Promise<PortalProfile> {
    return this.service.profile(user);
  }

  @Get("summary")
  @ApiOperation({ summary: "Indicateurs du tableau de bord client" })
  summary(@CurrentUser() user: AuthUser): Promise<PortalSummary> {
    return this.service.summary(clientIdOf(user));
  }

  @Get("offer")
  @ApiOperation({ summary: "Offre et droits du client connecté" })
  offer(@CurrentUser() user: AuthUser): Promise<PortalOffer> {
    return this.service.offer(clientIdOf(user));
  }

  @Get("images")
  @ApiOperation({ summary: "Lister les images conservées du client" })
  images(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(portalImageQuerySchema))
    query: z.output<typeof portalImageQuerySchema>,
  ): Promise<PortalImagePage> {
    return this.service.images(clientIdOf(user), query satisfies PortalImageQueryOutput);
  }

  @Get("images/:id/content")
  @ApiOperation({ summary: "Afficher une image conservée telle que reçue de la caméra" })
  async imageContent(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Res() res: Response,
  ): Promise<void> {
    const image = await this.service.imageContent(clientIdOf(user), id);
    res.setHeader("Content-Type", image.contentType);
    // Contenu immuable mais privé : jamais mis en cache par un intermédiaire.
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");
    image.stream.on("error", () => res.destroy());
    image.stream.pipe(res);
  }

  @Post("images/download")
  @HttpCode(200)
  @ApiOperation({ summary: "Obtenir un lien de téléchargement pour une ou plusieurs images" })
  downloadImages(
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
    @Body(new ZodValidationPipe(portalImageDownloadSchema))
    body: z.output<typeof portalImageDownloadSchema>,
  ): Promise<PortalDownloadLink> {
    return this.service.downloadImages(clientIdOf(user), user.id, meta, body.imageIds);
  }

  @Get("exports")
  @ApiOperation({ summary: "Lister les demandes d'export du client" })
  exports(@CurrentUser() user: AuthUser): Promise<PortalExportRequest[]> {
    return this.service.exports(clientIdOf(user));
  }

  @Post("exports")
  @ApiOperation({ summary: "Demander un export d'images" })
  createExport(
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
    @Body(new ZodValidationPipe(portalExportRequestSchema))
    body: PortalArchiveRequestInput,
  ): Promise<PortalExportRequest> {
    return this.service.createExport(clientIdOf(user), user, meta, body);
  }

  @Get("exports/:id/download")
  @HttpCode(200)
  @ApiOperation({ summary: "Obtenir le lien de téléchargement d'une archive prête" })
  downloadExport(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PortalDownloadLink> {
    return this.service.downloadExport(clientIdOf(user), id, user.id, meta);
  }

  @Get("protections")
  @ApiOperation({ summary: "Lister les protections de preuves du client" })
  protections(@CurrentUser() user: AuthUser): Promise<PortalEvidenceProtection[]> {
    return this.service.protections(clientIdOf(user));
  }

  @Post("protections")
  @ApiOperation({ summary: "Demander la protection d'une période d'images" })
  createProtection(
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
    @Body(new ZodValidationPipe(portalEvidenceProtectionRequestSchema))
    body: PortalArchiveRequestInput,
  ): Promise<PortalEvidenceProtection> {
    return this.service.createProtection(clientIdOf(user), user, meta, body);
  }

  @Post("protections/:id/renew")
  @HttpCode(200)
  @ApiOperation({ summary: "Demander le renouvellement d'une protection active" })
  renewProtection(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PortalEvidenceProtection> {
    return this.service.renewProtection(clientIdOf(user), id, user, meta);
  }
}

function clientIdOf(user: AuthUser): string {
  if (!user.clientId) {
    throw forbidden("PORTAL_ACCESS_DENIED", "Ce compte n'est pas rattaché à un espace client.");
  }
  return user.clientId;
}

import { Controller, Get } from "@nestjs/common";
import type { PortalCameraItem } from "@camera-ftp/shared";
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { type AuthUser, CurrentUser, RequirePermissions } from "../identity/auth.decorators";
import { CamerasService } from "./cameras.service";

@ApiTags("Portail client")
@ApiCookieAuth("cftp_at")
@ApiUnauthorizedResponse({ description: "Session absente ou invalide." })
@ApiForbiddenResponse({
  description: "Compte client inactif ou changement de mot de passe requis.",
})
@Controller("portal/cameras")
@RequirePermissions("portal.access")
export class PortalCamerasController {
  constructor(private readonly service: CamerasService) {}

  @Get()
  @ApiOperation({ summary: "Lister les caméras du client connecté" })
  @ApiOkResponse({ description: "Caméras appartenant au client connecté." })
  list(@CurrentUser() user: AuthUser): Promise<PortalCameraItem[]> {
    return this.service.portalList(user.clientId ?? "");
  }
}

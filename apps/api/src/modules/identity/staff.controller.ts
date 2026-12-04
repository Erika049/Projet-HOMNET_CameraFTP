import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { type StaffMember, staffCreateSchema, staffUpdateSchema } from "@camera-ftp/shared";
import type { z } from "zod";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { type AuthUser, CurrentUser, RequirePermissions } from "./auth.decorators";
import { StaffService } from "./staff.service";

@ApiTags("Équipe HOMNET")
@Controller("admin/staff")
@RequirePermissions("staff.manage")
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @ApiOperation({ summary: "Comptes HOMNET (super-administrateur)" })
  list(): Promise<StaffMember[]> {
    return this.staff.list();
  }

  @Post()
  @ApiOperation({ summary: "Crée un compte HOMNET et envoie son lien d'activation" })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(staffCreateSchema)) body: z.output<typeof staffCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StaffMember> {
    return this.staff.create(user, body, meta);
  }

  @Patch(":id")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(staffUpdateSchema)) body: z.output<typeof staffUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StaffMember> {
    return this.staff.update(user, id, body, meta);
  }

  @Post(":id/disable")
  @HttpCode(200)
  disable(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StaffMember> {
    return this.staff.setStatus(user, id, false, meta);
  }

  @Post(":id/reactivate")
  @HttpCode(200)
  reactivate(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StaffMember> {
    return this.staff.setStatus(user, id, true, meta);
  }
}

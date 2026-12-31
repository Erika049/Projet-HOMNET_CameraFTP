import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UnprocessableEntityException,
  HttpStatus,
} from "@nestjs/common";
import { AppException } from "../../common/errors";
import {
  CAMERA_SORT_FIELDS,
  cameraSortSchema,
  type CameraSortField,
  type SortState,
  cameraOwnershipTransferSchema,
  cameraStatusSchema,
  cameraStatusUpdateSchema,
  CAMERA_STATUSES,
  CAMERA_MANAGED_STATUSES,
  CAMERA_MANUFACTURERS,
  CAMERA_PROTOCOLS,
  createCameraSchema,
  updateCameraSchema,
  type CameraItem,
  type CameraListPage,
  type CameraOwnershipTransferItem,
  type CameraOwnershipTransferResult,
  type CameraStatus,
  type CameraTransferCredentials,
  type CreateCameraResult,
} from "@camera-ftp/shared";
import {
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import type { ZodError, ZodType } from "zod";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { type AuthUser, CurrentUser, RequirePermissions } from "../identity/auth.decorators";
import { CamerasService } from "./cameras.service";

type ListQuery = {
  page?: string;
  limit?: string;
  search?: string;
  status?: string;
  clientId?: string;
  sort?: string;
  order?: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const createCameraBodySchema = {
  type: "object",
  required: [
    "clientId",
    "name",
    "serialNumber",
    "manufacturer",
    "location",
    "resolutionWidth",
    "resolutionHeight",
  ],
  properties: {
    clientId: { type: "string", format: "uuid" },
    name: { type: "string", maxLength: 120 },
    serialNumber: { type: "string", maxLength: 80 },
    manufacturer: { type: "string", enum: [...CAMERA_MANUFACTURERS] },
    model: { type: "string", maxLength: 80, nullable: true },
    location: { type: "string", maxLength: 160 },
    resolutionWidth: { type: "integer", minimum: 1, maximum: 10000, example: 1920 },
    resolutionHeight: { type: "integer", minimum: 1, maximum: 10000, example: 1080 },
    transferProtocol: { type: "string", enum: [...CAMERA_PROTOCOLS], default: "SFTP" },
    captureIntervalSeconds: { type: "integer", minimum: 1, maximum: 3600, default: 3 },
  },
};

const updateCameraBodySchema = {
  type: "object",
  properties: {
    name: { type: "string", maxLength: 120 },
    manufacturer: { type: "string", enum: [...CAMERA_MANUFACTURERS] },
    model: { type: "string", maxLength: 80, nullable: true },
    location: { type: "string", maxLength: 160 },
    resolutionWidth: { type: "integer", minimum: 1, maximum: 10000 },
    resolutionHeight: { type: "integer", minimum: 1, maximum: 10000 },
    transferProtocol: { type: "string", enum: [...CAMERA_PROTOCOLS] },
    captureIntervalSeconds: { type: "integer", minimum: 1, maximum: 3600 },
  },
};

const cameraStatusBodySchema = {
  type: "object",
  required: ["status"],
  properties: { status: { type: "string", enum: [...CAMERA_MANAGED_STATUSES] } },
};

const ownershipTransferBodySchema = {
  type: "object",
  required: ["toClientId", "confirm"],
  properties: {
    toClientId: { type: "string", format: "uuid" },
    note: { type: "string", maxLength: 500 },
    confirm: { type: "boolean", enum: [true] },
  },
};

@ApiTags("Administration des caméras")
@ApiCookieAuth("cftp_at")
@ApiUnauthorizedResponse({ description: "Session absente ou invalide." })
@ApiForbiddenResponse({ description: "Profil insuffisant." })
@Controller("admin/cameras")
@RequirePermissions("cameras.read")
export class AdminCamerasController {
  constructor(private readonly service: CamerasService) {}

  @Get()
  @ApiOperation({ summary: "Lister et rechercher les caméras" })
  @ApiQuery({ name: "page", required: false, type: Number, example: 1 })
  @ApiQuery({ name: "limit", required: false, type: Number, example: 20 })
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({ name: "status", required: false, enum: [...CAMERA_STATUSES] })
  @ApiQuery({ name: "clientId", required: false, format: "uuid" })
  @ApiQuery({ name: "sort", required: false, enum: [...CAMERA_SORT_FIELDS] })
  @ApiQuery({ name: "order", required: false, enum: ["asc", "desc"] })
  @ApiOkResponse({ description: "Page de caméras avec leur client." })
  @ApiUnprocessableEntityResponse({ description: "Statut caméra invalide." })
  list(@Query() query: ListQuery): Promise<CameraListPage> {
    return this.service.list({
      page: positiveInteger(query.page, 1),
      pageSize: Math.min(100, positiveInteger(query.limit, 20)),
      search: query.search?.trim() || undefined,
      status: parseStatus(query.status),
      clientId: parseOptionalId(query.clientId),
      sort: parseSort(query),
    });
  }

  @Post()
  @RequirePermissions("cameras.manage")
  @ApiOperation({ summary: "Associer une caméra à un client" })
  @ApiBody({ schema: createCameraBodySchema })
  @ApiCreatedResponse({
    description:
      "Caméra créée au statut en attente avec son compte de transfert ; le mot de passe n’est retourné qu’ici.",
  })
  @ApiUnprocessableEntityResponse({ description: "Données caméra invalides." })
  create(
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CreateCameraResult> {
    return this.service.create(parseBody(createCameraSchema, body), user, meta);
  }

  @Get(":id")
  @ApiOperation({ summary: "Consulter une caméra" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Caméra et informations du client propriétaire." })
  get(@Param("id") id: string): Promise<CameraItem> {
    return this.service.get(parseId(id));
  }

  @Patch(":id")
  @RequirePermissions("cameras.manage")
  @ApiOperation({ summary: "Modifier les paramètres autorisés d’une caméra" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: updateCameraBodySchema })
  @ApiOkResponse({ description: "Caméra mise à jour." })
  @ApiUnprocessableEntityResponse({ description: "Données caméra invalides." })
  update(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CameraItem> {
    return this.service.update(parseId(id), parseBody(updateCameraSchema, body), user, meta);
  }

  @Patch(":id/status")
  @RequirePermissions("cameras.manage")
  @HttpCode(200)
  @ApiOperation({ summary: "Activer, déclarer hors ligne ou suspendre une caméra" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: cameraStatusBodySchema })
  @ApiOkResponse({ description: "Statut de la caméra mis à jour." })
  @ApiUnprocessableEntityResponse({ description: "Statut caméra invalide." })
  changeStatus(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CameraItem> {
    return this.service.changeStatus(
      parseId(id),
      parseBody(cameraStatusUpdateSchema, body),
      user,
      meta,
    );
  }

  @Post(":id/transfer-account/reset-password")
  @RequirePermissions("cameras.manage")
  @HttpCode(200)
  @ApiOperation({ summary: "Réinitialiser le mot de passe du compte de transfert" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Nouveau mot de passe du compte de transfert." })
  resetTransferPassword(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CameraTransferCredentials> {
    return this.service.resetTransferPassword(parseId(id), user, meta);
  }

  @Post(":id/ownership-transfer")
  @RequirePermissions("cameras.manage")
  @HttpCode(200)
  @ApiOperation({ summary: "Transférer la caméra à un autre client (§6.4, PC-9)" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: ownershipTransferBodySchema })
  @ApiOkResponse({ description: "Caméra transférée ; nouveau mot de passe affiché une fois." })
  @ApiConflictResponse({ description: "Même client, ou client non actif." })
  @ApiServiceUnavailableResponse({ description: "SFTPGo indisponible : rien n’est transféré." })
  @ApiUnprocessableEntityResponse({ description: "Client manquant ou transfert non confirmé." })
  transferOwnership(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CameraOwnershipTransferResult> {
    return this.service.transferOwnership(
      parseId(id),
      parseBody(cameraOwnershipTransferSchema, body),
      user,
      meta,
    );
  }

  @Get(":id/ownership-transfers")
  @ApiOperation({ summary: "Historique des transferts de propriété d’une caméra" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Transferts, du plus récent au plus ancien." })
  listOwnershipTransfers(@Param("id") id: string): Promise<CameraOwnershipTransferItem[]> {
    return this.service.listOwnershipTransfers(parseId(id));
  }
}

function parseBody<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw invalidRequest(parsed.error);
  return parsed.data;
}

function parseSort(query: ListQuery): SortState<CameraSortField> {
  const parsed = cameraSortSchema.safeParse({
    sort: query.sort || undefined,
    order: query.order || undefined,
  });
  if (!parsed.success) {
    // Même réponse que les autres listes (ZodValidationPipe) : 400 VALIDATION_ERROR.
    throw new AppException(
      "VALIDATION_ERROR",
      "Le tri demandé est invalide.",
      HttpStatus.BAD_REQUEST,
    );
  }
  return parsed.data;
}

function parseStatus(value: string | undefined): CameraStatus | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = cameraStatusSchema.safeParse(value);
  if (!parsed.success) {
    throw new UnprocessableEntityException({
      code: "INVALID_CAMERA_STATUS",
      message: "Le statut caméra demandé est invalide.",
    });
  }
  return parsed.data;
}

function parseOptionalId(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  return parseId(value);
}

function parseId(value: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new BadRequestException({
      code: "INVALID_CAMERA_ID",
      message: "L’identifiant de la caméra est invalide.",
    });
  }
  return value;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function invalidRequest(error: ZodError): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: "INVALID_CAMERA_REQUEST",
    message: "Les paramètres de la caméra sont invalides.",
    details: error.issues,
  });
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  createVideoRequestSchema,
  VIDEO_CADENCES,
  VIDEO_STATUSES,
  videoPreviewQuerySchema,
  videoStatusSchema,
  type CreateVideoRequestInput,
  type DownloadLink,
  type VideoItem,
  type VideoPreview,
  type VideoPreviewQuery,
  type VideoStatus,
} from "@camera-ftp/shared";
import {
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import type { ZodError } from "zod";
import { ClientAuthGuard, CurrentClientId } from "../../auth/client-auth.guard";
import { AppException, notFound, unprocessable } from "../../common/errors";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser, CurrentUser } from "../identity/auth.decorators";
import { VideoPresenter } from "./video.presenter";
import { VideoService } from "./video.service";

type PreviewQuery = {
  cameraId?: string;
  from?: string;
  to?: string;
  cadence?: string;
};

type ListQuery = {
  page?: string;
  limit?: string;
  status?: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const missingRangeSchema = {
  type: "object",
  required: ["from", "to"],
  properties: {
    from: { type: "string", format: "date-time" },
    to: { type: "string", format: "date-time" },
  },
};

const createVideoBodySchema = {
  type: "object",
  required: ["cameraId", "from", "to"],
  properties: {
    cameraId: { type: "string", format: "uuid" },
    from: { type: "string", format: "date-time" },
    to: { type: "string", format: "date-time" },
    cadence: { type: "integer", enum: [...VIDEO_CADENCES], default: 15 },
    name: { type: "string", maxLength: 80 },
    regenerate: { type: "boolean", default: false },
  },
};

const videoPreviewItemSchema = {
  type: "object",
  required: ["id", "name", "cameraId", "cameraName", "from", "to", "cadence", "status"],
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string" },
    cameraId: { type: "string", format: "uuid" },
    cameraName: { type: "string" },
    from: { type: "string", format: "date-time" },
    to: { type: "string", format: "date-time" },
    cadence: { type: "integer", enum: [...VIDEO_CADENCES] },
    status: { type: "string", enum: [...VIDEO_STATUSES] },
  },
};

const videoItemSchema = {
  ...videoPreviewItemSchema,
  required: [...videoPreviewItemSchema.required, "createdAt", "imageCount", "progressPercent"],
  properties: {
    ...videoPreviewItemSchema.properties,
    createdAt: { type: "string", format: "date-time" },
    imageCount: { type: "integer" },
    durationSeconds: { type: "integer" },
    progressPercent: { type: "integer", minimum: 0, maximum: 100 },
    sizeBytes: { type: "integer", nullable: true },
    videoUrl: { type: "string", nullable: true },
    warning: { type: "string", nullable: true },
  },
};

const videoPreviewSchema = {
  type: "object",
  required: ["imageCount", "estimatedDurationSeconds", "missingRanges"],
  properties: {
    imageCount: { type: "integer" },
    estimatedDurationSeconds: { type: "integer" },
    missingRanges: { type: "array", items: missingRangeSchema },
    existingVideo: { ...videoPreviewItemSchema, nullable: true },
  },
};

const downloadLinkSchema = {
  type: "object",
  required: ["url", "fileName", "expiresAt"],
  properties: {
    url: { type: "string" },
    fileName: { type: "string" },
    expiresAt: { type: "string", format: "date-time" },
  },
};

@ApiTags("Vidéos")
@ApiCookieAuth("cftp_at")
@ApiUnauthorizedResponse({ description: "Session absente ou invalide." })
@Controller("portal/videos")
@UseGuards(ClientAuthGuard)
export class VideoController {
  constructor(
    private readonly service: VideoService,
    private readonly presenter: VideoPresenter,
    private readonly audit: AuditService,
  ) {}

  @Get("preview")
  @ApiOperation({ summary: "Prévisualiser une génération de vidéo" })
  @ApiQuery({ name: "cameraId", required: true, format: "uuid" })
  @ApiQuery({ name: "from", required: true, format: "date-time" })
  @ApiQuery({ name: "to", required: true, format: "date-time" })
  @ApiQuery({ name: "cadence", required: false, enum: [...VIDEO_CADENCES] })
  @ApiOkResponse({
    description: "Images disponibles, durée estimée et plages manquantes.",
    schema: videoPreviewSchema,
  })
  @ApiUnprocessableEntityResponse({ description: "Période ou cadence invalide." })
  preview(
    @CurrentClientId() clientId: string,
    @Query() query: PreviewQuery,
  ): Promise<VideoPreview> {
    return this.service.preview(clientId, parsePreviewQuery(query));
  }

  @Post()
  @ApiOperation({ summary: "Créer une demande de vidéo timelapse" })
  @ApiBody({ schema: createVideoBodySchema })
  @ApiCreatedResponse({
    description: "Demande créée et publiée dans la file timelapse.",
    schema: videoItemSchema,
  })
  @ApiUnprocessableEntityResponse({ description: "Demande invalide ou quota atteint." })
  async create(
    @CurrentClientId() clientId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<VideoItem> {
    const input = parseCreateInput(body);
    const created = await this.service.create(clientId, input);
    const item = await this.presenter.present(await this.service.get(clientId, created.id));
    // Journal d'audit (IAM-07) : génération vidéo demandée.
    await this.audit.recordSafely({
      action: "video.requested",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "timelapse_video", id: created.id, label: item.name },
      metadata: {
        cameraId: input.cameraId,
        from: input.from,
        to: input.to,
        cadence: input.cadence,
      },
    });
    return item;
  }

  @Get()
  @ApiOperation({ summary: "Lister les vidéos du client connecté" })
  @ApiQuery({ name: "page", required: false, type: Number, example: 1 })
  @ApiQuery({ name: "limit", required: false, type: Number, example: 50 })
  @ApiQuery({ name: "status", required: false, enum: [...VIDEO_STATUSES] })
  @ApiOkResponse({
    description: "Vidéos non supprimées du client.",
    schema: { type: "array", items: videoItemSchema },
  })
  @ApiUnprocessableEntityResponse({ description: "Statut vidéo invalide." })
  async list(@CurrentClientId() clientId: string, @Query() query: ListQuery): Promise<VideoItem[]> {
    const { items } = await this.service.list(
      clientId,
      positiveInteger(query.page, 1),
      positiveInteger(query.limit, 50),
      parseStatus(query.status),
    );
    return Promise.all(items.map((item) => this.presenter.present(item)));
  }

  @Get(":id")
  @ApiOperation({ summary: "Consulter une vidéo" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ description: "Vidéo du client connecté.", schema: videoItemSchema })
  @ApiNotFoundResponse({ description: "Vidéo introuvable pour ce client." })
  async get(@CurrentClientId() clientId: string, @Param("id") id: string): Promise<VideoItem> {
    return this.presenter.present(await this.service.get(clientId, parseId(id)));
  }

  @Post(":id/download")
  @ApiOperation({ summary: "Obtenir un lien de téléchargement signé" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    description: "Lien signé, nom de fichier et date d’expiration.",
    schema: downloadLinkSchema,
  })
  @ApiNotFoundResponse({ description: "Vidéo introuvable ou pas encore prête." })
  async download(
    @CurrentClientId() clientId: string,
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<DownloadLink> {
    const record = await this.service.get(clientId, parseId(id));
    const link = await this.presenter.downloadLink(record);
    if (!link) {
      throw notFound(
        "VIDEO_NOT_READY",
        "Cette vidéo n'est pas encore disponible au téléchargement.",
      );
    }
    await this.audit.recordSafely({
      action: "file.link_issued",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "timelapse_video", id: record.id, label: link.fileName },
      metadata: { kind: "video", expiresAt: link.expiresAt },
    });
    return link;
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "Supprimer logiquement une vidéo" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiNoContentResponse({ description: "Vidéo supprimée logiquement." })
  @ApiNotFoundResponse({ description: "Vidéo introuvable pour ce client." })
  async remove(
    @CurrentClientId() clientId: string,
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    const videoId = parseId(id);
    await this.service.remove(clientId, videoId);
    await this.audit.recordSafely({
      action: "video.deleted",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "timelapse_video", id: videoId },
    });
  }
}

function parsePreviewQuery(query: PreviewQuery): VideoPreviewQuery {
  const parsed = videoPreviewQuerySchema.safeParse({
    cameraId: query.cameraId,
    from: query.from,
    to: query.to,
    cadence: query.cadence === undefined ? undefined : Number(query.cadence),
  });
  if (!parsed.success) throw invalidRequest(parsed.error);
  return parsed.data;
}

function parseCreateInput(body: unknown): CreateVideoRequestInput {
  const parsed = createVideoRequestSchema.safeParse(body);
  if (!parsed.success) throw invalidRequest(parsed.error);
  return parsed.data;
}

function parseStatus(value: string | undefined): VideoStatus | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = videoStatusSchema.safeParse(value);
  if (!parsed.success) {
    throw unprocessable("INVALID_VIDEO_STATUS", "Le statut vidéo demandé est invalide.");
  }
  return parsed.data;
}

function parseId(value: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new AppException(
      "INVALID_VIDEO_ID",
      "L'identifiant de la vidéo est invalide.",
      HttpStatus.BAD_REQUEST,
    );
  }
  return value;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Premier motif de validation (ex. « L'heure de fin doit être postérieure… ») affiché tel quel. */
function invalidRequest(error: ZodError): AppException {
  return unprocessable(
    "INVALID_VIDEO_REQUEST",
    error.issues[0]?.message ?? "Les paramètres de la vidéo sont invalides.",
    error.issues,
  );
}

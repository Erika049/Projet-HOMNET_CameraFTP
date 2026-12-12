import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import {
  createVideoRequestSchema,
  videoPreviewQuerySchema,
  videoStatusSchema,
  type CreateVideoRequestInput,
  type DownloadLink,
  type VideoItem,
  type VideoPreview,
  type VideoPreviewQuery,
  type VideoStatus,
} from "@camera-ftp/shared";
import type { ZodError } from "zod";
import { ClientAuthGuard, CurrentClientId } from "../../auth/client-auth.guard";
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

@Controller("portal/videos")
@UseGuards(ClientAuthGuard)
export class VideoController {
  constructor(
    private readonly service: VideoService,
    private readonly presenter: VideoPresenter,
  ) {}

  @Get("preview")
  preview(
    @CurrentClientId() clientId: string,
    @Query() query: PreviewQuery,
  ): Promise<VideoPreview> {
    return this.service.preview(clientId, parsePreviewQuery(query));
  }

  @Post()
  async create(@CurrentClientId() clientId: string, @Body() body: unknown): Promise<VideoItem> {
    const created = await this.service.create(clientId, parseCreateInput(body));
    return this.presenter.present(await this.service.get(clientId, created.id));
  }

  @Get()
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
  async get(@CurrentClientId() clientId: string, @Param("id") id: string): Promise<VideoItem> {
    return this.presenter.present(await this.service.get(clientId, parseId(id)));
  }

  @Post(":id/download")
  async download(
    @CurrentClientId() clientId: string,
    @Param("id") id: string,
  ): Promise<DownloadLink> {
    const record = await this.service.get(clientId, parseId(id));
    const link = await this.presenter.downloadLink(record);
    if (!link) {
      throw new NotFoundException({
        code: "VIDEO_NOT_READY",
        message: "Cette vidéo n'est pas encore disponible au téléchargement.",
      });
    }
    return link;
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@CurrentClientId() clientId: string, @Param("id") id: string): Promise<void> {
    return this.service.remove(clientId, parseId(id));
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
    throw new UnprocessableEntityException({
      code: "INVALID_VIDEO_STATUS",
      message: "Le statut vidéo demandé est invalide.",
    });
  }
  return parsed.data;
}

function parseId(value: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new BadRequestException({
      code: "INVALID_VIDEO_ID",
      message: "L'identifiant de la vidéo est invalide.",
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
    code: "INVALID_VIDEO_REQUEST",
    message: "Les paramètres de la vidéo sont invalides.",
    details: error.issues,
  });
}

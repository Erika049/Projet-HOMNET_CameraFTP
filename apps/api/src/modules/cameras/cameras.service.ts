import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CameraItem,
  CameraListPage,
  CameraStatusUpdateInput,
  CreateCameraInput,
  PortalCameraItem,
  UpdateCameraInput,
} from "@camera-ftp/shared";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import type { CameraListInput, UpdateCameraRecord } from "./cameras.types";

@Injectable()
export class CamerasService {
  constructor(
    private readonly repository: CamerasRepository,
    private readonly presenter: CamerasPresenter,
  ) {}

  async list(input: CameraListInput): Promise<CameraListPage> {
    const { items, total } = await this.repository.list(input);
    return {
      items: items.map((item) => this.presenter.present(item)),
      total,
      page: input.page,
      pageSize: input.pageSize,
    };
  }

  async get(id: string): Promise<CameraItem> {
    const record = await this.repository.findDetail(id);
    if (!record) throw this.notFound();
    return this.presenter.present(record);
  }

  async create(input: CreateCameraInput): Promise<CameraItem> {
    if (!(await this.repository.clientExists(input.clientId))) {
      throw new NotFoundException({
        code: "CAMERA_CLIENT_NOT_FOUND",
        message: "Le client propriétaire est introuvable.",
      });
    }

    try {
      const record = await this.repository.create({
        clientId: input.clientId,
        name: input.name,
        serialNumber: normalizeSerial(input.serialNumber),
        manufacturer: input.manufacturer,
        model: normalizeNullable(input.model),
        location: input.location,
        resolution: input.resolution,
        transferProtocol: input.transferProtocol ?? "ftp",
        captureIntervalSeconds: input.captureIntervalSeconds ?? 3,
      });
      return this.presenter.present(record);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({
          code: "CAMERA_SERIAL_CONFLICT",
          message: "Ce numéro de série est déjà associé à une caméra.",
        });
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateCameraInput): Promise<CameraItem> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();

    const data: UpdateCameraRecord = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.manufacturer !== undefined) data.manufacturer = input.manufacturer;
    if (input.model !== undefined) data.model = normalizeNullable(input.model);
    if (input.location !== undefined) data.location = input.location;
    if (input.resolution !== undefined) data.resolution = input.resolution;
    if (input.transferProtocol !== undefined) data.transferProtocol = input.transferProtocol;
    if (input.captureIntervalSeconds !== undefined) {
      data.captureIntervalSeconds = input.captureIntervalSeconds;
    }

    const record = await this.repository.update(id, data);
    return this.presenter.present(record);
  }

  async changeStatus(id: string, input: CameraStatusUpdateInput): Promise<CameraItem> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    const record = await this.repository.updateStatus(id, input.status);
    return this.presenter.present(record);
  }

  async portalList(clientId: string): Promise<PortalCameraItem[]> {
    const records = await this.repository.findPortalCameras(clientId);
    return records.map((record) => this.presenter.presentPortal(record));
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: "CAMERA_NOT_FOUND",
      message: "La caméra demandée est introuvable.",
    });
  }
}

function normalizeSerial(value: string): string {
  return value.trim().toUpperCase();
}

function normalizeNullable(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

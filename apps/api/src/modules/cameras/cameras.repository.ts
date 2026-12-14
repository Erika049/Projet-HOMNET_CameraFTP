import { Injectable } from "@nestjs/common";
import type { CameraStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  cameraListInclude,
  portalCameraSelect,
  type CameraListInput,
  type CameraRecord,
  type CreateCameraRecord,
  type PortalCameraRecord,
  type UpdateCameraRecord,
} from "./cameras.types";

@Injectable()
export class CamerasRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(input: CameraListInput): Promise<{ items: CameraRecord[]; total: number }> {
    const search = input.search?.trim();
    const where: Prisma.CameraWhereInput = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.clientId ? { clientId: input.clientId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { serialNumber: { contains: search, mode: "insensitive" } },
              { location: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.camera.findMany({
        where,
        include: cameraListInclude,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.camera.count({ where }),
    ]);

    return { items, total };
  }

  findDetail(id: string): Promise<CameraRecord | null> {
    return this.prisma.camera.findUnique({
      where: { id },
      include: cameraListInclude,
    });
  }

  findPortalCameras(clientId: string): Promise<PortalCameraRecord[]> {
    return this.prisma.camera.findMany({
      where: { clientId },
      select: portalCameraSelect,
      orderBy: { name: "asc" },
    });
  }

  async clientExists(clientId: string): Promise<boolean> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true },
    });
    return client !== null;
  }

  create(input: CreateCameraRecord): Promise<CameraRecord> {
    return this.prisma.camera.create({
      data: {
        clientId: input.clientId,
        name: input.name,
        serialNumber: input.serialNumber,
        manufacturer: input.manufacturer,
        model: input.model,
        location: input.location,
        resolution: input.resolution,
        transferProtocol: input.transferProtocol,
        captureIntervalSeconds: input.captureIntervalSeconds,
        status: "en_attente",
      },
      include: cameraListInclude,
    });
  }

  update(id: string, input: UpdateCameraRecord): Promise<CameraRecord> {
    return this.prisma.camera.update({
      where: { id },
      data: input,
      include: cameraListInclude,
    });
  }

  updateStatus(id: string, status: CameraStatus): Promise<CameraRecord> {
    return this.prisma.camera.update({
      where: { id },
      data: { status },
      include: cameraListInclude,
    });
  }
}

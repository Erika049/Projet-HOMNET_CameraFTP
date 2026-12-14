import { Injectable } from "@nestjs/common";
import type { CameraStatus, CameraTransferAccountStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  cameraListInclude,
  portalCameraSelect,
  type CameraClientRecord,
  type CameraListInput,
  type CameraRecord,
  type CreateCameraRecord,
  type CreateTransferAccountRecord,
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

  findClient(clientId: string): Promise<CameraClientRecord | null> {
    return this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, companyName: true, status: true },
    });
  }

  create(
    id: string,
    input: CreateCameraRecord,
    transferAccount: CreateTransferAccountRecord,
  ): Promise<CameraRecord> {
    return this.prisma.camera.create({
      data: {
        id,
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
        transferAccount: { create: transferAccount },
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

  updateStatus(
    id: string,
    status: CameraStatus,
    transferStatus?: CameraTransferAccountStatus,
  ): Promise<CameraRecord> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.camera.update({ where: { id }, data: { status } });
      if (transferStatus) {
        await transaction.cameraTransferAccount.updateMany({
          where: { cameraId: id },
          data: { status: transferStatus },
        });
      }
      return transaction.camera.findUniqueOrThrow({
        where: { id },
        include: cameraListInclude,
      });
    });
  }

  async updateTransferAccountStatus(
    cameraId: string,
    status: CameraTransferAccountStatus,
  ): Promise<void> {
    await this.prisma.cameraTransferAccount.updateMany({
      where: { cameraId },
      data: { status },
    });
  }

  async markPasswordReset(cameraId: string): Promise<void> {
    await this.prisma.cameraTransferAccount.update({
      where: { cameraId },
      data: { lastPasswordResetAt: new Date() },
    });
  }

  async findTransferAccountsByClient(
    clientId: string,
  ): Promise<{ cameraId: string; username: string; cameraStatus: CameraStatus }[]> {
    const accounts = await this.prisma.cameraTransferAccount.findMany({
      where: { camera: { clientId } },
      select: { username: true, cameraId: true, camera: { select: { status: true } } },
      orderBy: { createdAt: "asc" },
    });
    return accounts.map((account) => ({
      cameraId: account.cameraId,
      username: account.username,
      cameraStatus: account.camera.status,
    }));
  }
}

import { Injectable } from "@nestjs/common";
import type { CameraStatus, Prisma, TransferAccountStatus, TransferProtocol } from "@prisma/client";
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
      select: { id: true, name: true, status: true },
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
        resolutionWidth: input.resolutionWidth,
        resolutionHeight: input.resolutionHeight,
        protocol: input.protocol,
        captureIntervalSeconds: input.captureIntervalSeconds,
        status: "PENDING",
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
    transferStatus?: TransferAccountStatus,
  ): Promise<CameraRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const previous = await transaction.camera.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      await transaction.camera.update({ where: { id }, data: { status } });
      if (previous.status !== status) {
        await transaction.cameraStatusHistory.create({
          data: { cameraId: id, fromStatus: previous.status, toStatus: status },
        });
      }
      if (transferStatus) {
        await transaction.transferAccount.updateMany({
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
    status: TransferAccountStatus,
  ): Promise<void> {
    await this.prisma.transferAccount.updateMany({
      where: { cameraId },
      data: { status },
    });
  }

  async markPasswordReset(cameraId: string): Promise<void> {
    await this.prisma.transferAccount.update({
      where: { cameraId },
      data: { passwordSetAt: new Date() },
    });
  }

  async findTransferAccountsByClient(
    clientId: string,
  ): Promise<{ cameraId: string; username: string; cameraStatus: CameraStatus }[]> {
    const accounts = await this.prisma.transferAccount.findMany({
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

  /** Tous les comptes de transfert, pour réappliquer la configuration globale (taille, stockage). */
  async listTransferAccounts(): Promise<
    { username: string; cameraId: string; protocol: TransferProtocol }[]
  > {
    const accounts = await this.prisma.transferAccount.findMany({
      select: { username: true, cameraId: true, camera: { select: { protocol: true } } },
      orderBy: { createdAt: "asc" },
    });
    return accounts.map((a) => ({
      username: a.username,
      cameraId: a.cameraId,
      protocol: a.camera.protocol,
    }));
  }

  /** Caméra propriétaire d'un compte de transfert (émetteur d'un dépôt SFTPGo). */
  async findByTransferUsername(username: string): Promise<{
    cameraId: string;
    cameraStatus: CameraStatus;
    protocol: TransferProtocol;
  } | null> {
    const account = await this.prisma.transferAccount.findUnique({
      where: { username },
      select: { camera: { select: { id: true, status: true, protocol: true } } },
    });
    return account
      ? {
          cameraId: account.camera.id,
          cameraStatus: account.camera.status,
          protocol: account.camera.protocol,
        }
      : null;
  }
}

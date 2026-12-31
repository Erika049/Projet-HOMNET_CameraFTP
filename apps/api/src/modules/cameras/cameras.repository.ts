import type { CameraSortField, SortState } from "@camera-ftp/shared";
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
  type FormerCameraRecord,
  ownershipTransferInclude,
  type OwnershipTransferInput,
  type OwnershipTransferRecord,
  type PortalCameraRecord,
  type UpdateCameraRecord,
} from "./cameras.types";

/** Tri de la liste (PH-14) ; l'identifiant départage les égalités pour une pagination stable. */
function cameraOrderBy({
  sort,
  order,
}: SortState<CameraSortField>): Prisma.CameraOrderByWithRelationInput[] {
  const byColumn: Record<CameraSortField, Prisma.CameraOrderByWithRelationInput[]> = {
    name: [{ name: order }],
    client: [{ client: { name: order } }],
    model: [{ manufacturer: order }, { model: { sort: order, nulls: "last" } }],
    captureInterval: [{ captureIntervalSeconds: order }],
    lastImageAt: [{ lastImageAt: { sort: order, nulls: "last" } }],
    status: [{ status: order }],
    protocol: [{ protocol: order }],
    createdAt: [{ createdAt: order }],
  };
  return [...byColumn[sort], { id: "asc" }];
}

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
        orderBy: cameraOrderBy(input.sort ?? { sort: "createdAt", order: "desc" }),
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
      // Après un transfert, seules les images de ce client comptent (pas celles de l'ancien).
      select: { ...portalCameraSelect, _count: { select: { images: { where: { clientId } } } } },
      orderBy: { name: "asc" },
    });
  }

  /**
   * Transfert de propriété (CAM-07) en une transaction : historique du transfert, nouveau
   * client et état, compte de transfert, et entrée d'audit via `record`.
   */
  transferOwnership(
    input: OwnershipTransferInput,
    record: (transaction: Prisma.TransactionClient, transferId: string) => Promise<unknown>,
  ): Promise<{ camera: CameraRecord; transfer: OwnershipTransferRecord }> {
    return this.prisma.$transaction(async (transaction) => {
      const transfer = await transaction.cameraOwnershipTransfer.create({
        data: {
          cameraId: input.cameraId,
          fromClientId: input.fromClientId,
          toClientId: input.toClientId,
          performedById: input.performedById,
          transferredAt: input.transferredAt,
          oldImagesDeleteAt: input.oldImagesDeleteAt,
          note: input.note,
        },
        include: ownershipTransferInclude,
      });
      await transaction.camera.update({
        where: { id: input.cameraId },
        data: { clientId: input.toClientId, status: input.status },
      });
      if (input.previousStatus !== input.status) {
        await transaction.cameraStatusHistory.create({
          data: {
            cameraId: input.cameraId,
            fromStatus: input.previousStatus,
            toStatus: input.status,
            reason: "Transfert de propriété",
          },
        });
      }
      if (input.transferStatus) {
        await transaction.transferAccount.updateMany({
          where: { cameraId: input.cameraId },
          data: { status: input.transferStatus, passwordSetAt: input.transferredAt },
        });
      }
      await record(transaction, transfer.id);
      const camera = await transaction.camera.findUniqueOrThrow({
        where: { id: input.cameraId },
        include: cameraListInclude,
      });
      return { camera, transfer };
    });
  }

  listOwnershipTransfers(cameraId: string): Promise<OwnershipTransferRecord[]> {
    return this.prisma.cameraOwnershipTransfer.findMany({
      where: { cameraId },
      include: ownershipTransferInclude,
      orderBy: { transferredAt: "desc" },
    });
  }

  /**
   * Caméras cédées par ce client dont les anciennes images sont encore conservées (PC-9) :
   * dernier transfert de chaque caméra sortie de chez lui, si elle n'y est pas revenue.
   */
  async findFormerCameras(clientId: string, now: Date): Promise<FormerCameraRecord[]> {
    const transfers = await this.prisma.cameraOwnershipTransfer.findMany({
      where: {
        fromClientId: clientId,
        oldImagesDeleteAt: { gt: now },
        camera: { NOT: { clientId } },
      },
      select: {
        cameraId: true,
        transferredAt: true,
        oldImagesDeleteAt: true,
        camera: { select: { name: true } },
      },
      orderBy: { transferredAt: "desc" },
    });
    const latest = new Map<string, FormerCameraRecord>();
    for (const t of transfers) {
      if (latest.has(t.cameraId)) continue;
      latest.set(t.cameraId, {
        cameraId: t.cameraId,
        name: t.camera.name,
        transferredAt: t.transferredAt,
        oldImagesDeleteAt: t.oldImagesDeleteAt,
      });
    }
    return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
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

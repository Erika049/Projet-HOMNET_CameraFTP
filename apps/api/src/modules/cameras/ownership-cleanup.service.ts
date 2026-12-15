import { Injectable, Logger } from "@nestjs/common";
import { SYSTEM_ACTOR } from "../audit/audit.service";
import { SYSTEM_META } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";

export interface OwnershipCleanupResult {
  transfersProcessed: number;
  imagesDeleted: number;
  objectsDeleted: number;
  foldersMarked: number;
}

/**
 * Purge J+30 des images de l'ancien propriétaire après un transfert de caméra
 * (CON-08, PC-9).Pendant les 30 jours suivant le transfert, les images de
 * l'ancien client restent conservées et exportables par HOMNET ; passé ce
 * délai, elles sont supprimées définitivement (lignes et objets MinIO) et les
 * dossiers concernés sont marqués DELETED. Le nouveau propriétaire n'est jamais
 * affecté : seules les images reçues avant le transfert sont concernées.
 */
@Injectable()
export class OwnershipCleanupService {
  private readonly logger = new Logger(OwnershipCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly minio: MinioService,
    private readonly audit: AuditService,
  ) {}

  async run(now: Date = new Date()): Promise<OwnershipCleanupResult> {
    const pending = await this.prisma.cameraOwnershipTransfer.findMany({
      where: { oldImagesDeleteAt: { lte: now }, oldImagesDeletedAt: null },
      include: {
        camera: { select: { id: true, name: true } },
        fromClient: { select: { id: true, name: true } },
        toClient: { select: { name: true } },
      },
    });

    const result: OwnershipCleanupResult = {
      transfersProcessed: 0,
      imagesDeleted: 0,
      objectsDeleted: 0,
      foldersMarked: 0,
    };

    for (const transfer of pending) {
      try {
        const stats = await this.cleanupTransfer(transfer, now);
        result.transfersProcessed += 1;
        result.imagesDeleted += stats.imagesDeleted;
        result.objectsDeleted += stats.objectsDeleted;
        result.foldersMarked += stats.foldersMarked;
      } catch (error) {
        this.logger.error(
          `Purge J+30 impossible pour le transfert ${transfer.id} (${transfer.camera.name})`,
          error,
        );
      }
    }

    if (result.transfersProcessed > 0) {
      this.logger.log(JSON.stringify({ msg: "Ownership cleanup run", ...result }));
    }
    return result;
  }

  private async cleanupTransfer(
    transfer: {
      id: string;
      cameraId: string;
      fromClientId: string | null;
      toClientId: string;
      transferredAt: Date;
      camera: { id: string; name: string };
      fromClient: { id: string; name: string } | null;
      toClient: { name: string };
    },
    now: Date,
  ): Promise<{ imagesDeleted: number; objectsDeleted: number; foldersMarked: number }> {
    if (!transfer.fromClientId || !transfer.fromClient) {
      await this.markDone(transfer.id, now);
      return { imagesDeleted: 0, objectsDeleted: 0, foldersMarked: 0 };
    }

    const images = await this.prisma.image.findMany({
      where: {
        clientId: transfer.fromClientId,
        cameraId: transfer.cameraId,
        receivedAt: { lt: transfer.transferredAt },
      },
      select: {
        id: true,
        receivedAt: true,
        folderId: true,
        objectKey: true,
        thumbnailKey: true,
        compressedKey: true,
      },
    });

    let objectsDeleted = 0;
    for (const image of images) {
      for (const key of [image.objectKey, image.thumbnailKey, image.compressedKey]) {
        if (key) {
          await this.minio.removeObject(key);
          objectsDeleted += 1;
        }
      }
    }

    if (images.length > 0) {
      await this.prisma.image.deleteMany({
        where: {
          clientId: transfer.fromClientId,
          cameraId: transfer.cameraId,
          receivedAt: { lt: transfer.transferredAt },
        },
      });
    }

    // Les dossiers de l'ancien client pour cette caméra sont soldés : plus
    // aucune image ne les alimente, on les marque DELETED pour l'historique.
    const folderIds = [...new Set(images.map((i) => i.folderId))];
    let foldersMarked = 0;
    for (const folderId of folderIds) {
      const remaining = await this.prisma.image.count({ where: { folderId } });
      if (remaining === 0) {
        await this.prisma.dayFolder.updateMany({
          where: { id: folderId, deletedAt: null },
          data: {
            deletedAt: now,
            retentionStage: "DELETED",
            imageCount: 0,
            totalBytes: 0n,
          },
        });
        foldersMarked += 1;
      }
    }

    await this.markDone(transfer.id, now);
    await this.audit.recordSafely({
      action: "camera.transfer.cleanup",
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      clientId: transfer.fromClientId,
      target: { type: "camera", id: transfer.cameraId, label: transfer.camera.name },
      metadata: {
        transferId: transfer.id,
        fromClient: transfer.fromClient.name,
        toClient: transfer.toClient.name,
        imagesDeleted: images.length,
        objectsDeleted,
        foldersMarked,
      },
    });

    return { imagesDeleted: images.length, objectsDeleted, foldersMarked };
  }

  private markDone(transferId: string, now: Date): Promise<unknown> {
    return this.prisma.cameraOwnershipTransfer.update({
      where: { id: transferId },
      data: { oldImagesDeletedAt: now },
    });
  }
}

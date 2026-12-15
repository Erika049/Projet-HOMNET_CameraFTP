import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CameraItem,
  CameraListPage,
  CameraStatusUpdateInput,
  CameraTransferCredentials,
  CameraTransferInput,
  CreateCameraInput,
  CreateCameraResult,
  OwnershipTransferItem,
  PortalCameraItem,
  UpdateCameraInput,
} from "@camera-ftp/shared";
import { randomUUID } from "node:crypto";
import { unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import type { CameraListInput, UpdateCameraRecord } from "./cameras.types";

const OWNERSHIP_TRANSFER_GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

@Injectable()
export class CamerasService {
  constructor(
    private readonly repository: CamerasRepository,
    private readonly presenter: CamerasPresenter,
    private readonly transferAccounts: CameraTransferAccountsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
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

  async create(input: CreateCameraInput): Promise<CreateCameraResult> {
    const client = await this.repository.findClient(input.clientId);
    if (!client) {
      throw new NotFoundException({
        code: "CAMERA_CLIENT_NOT_FOUND",
        message: "Le client propriétaire est introuvable.",
      });
    }

    const cameraId = randomUUID();
    let transferAccount: Awaited<ReturnType<CameraTransferAccountsService["provision"]>>;
    try {
      transferAccount = await this.transferAccounts.provision(cameraId, "PENDING", client.status);
    } catch {
      throw new ServiceUnavailableException({
        code: "CAMERA_TRANSFER_ACCOUNT_PROVISIONING_FAILED",
        message: "Le compte de transfert de la caméra n’a pas pu être créé.",
      });
    }

    try {
      const record = await this.repository.create(
        cameraId,
        {
          clientId: input.clientId,
          name: input.name,
          serialNumber: normalizeSerial(input.serialNumber),
          manufacturer: input.manufacturer,
          model: normalizeNullable(input.model),
          location: input.location,
          resolutionWidth: input.resolutionWidth,
          resolutionHeight: input.resolutionHeight,
          protocol: input.transferProtocol ?? "SFTP",
          captureIntervalSeconds: input.captureIntervalSeconds ?? 3,
        },
        transferAccount.record,
      );
      return {
        camera: this.presenter.present(record),
        transferAccount: transferAccount.credentials,
      };
    } catch (error) {
      await this.transferAccounts.remove(transferAccount.credentials.username);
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
    if (input.resolutionWidth !== undefined) data.resolutionWidth = input.resolutionWidth;
    if (input.resolutionHeight !== undefined) data.resolutionHeight = input.resolutionHeight;
    if (input.transferProtocol !== undefined) data.protocol = input.transferProtocol;
    if (input.captureIntervalSeconds !== undefined) {
      data.captureIntervalSeconds = input.captureIntervalSeconds;
    }

    const record = await this.repository.update(id, data);
    return this.presenter.present(record);
  }

  async changeStatus(id: string, input: CameraStatusUpdateInput): Promise<CameraItem> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();

    let transferStatus: Awaited<ReturnType<CameraTransferAccountsService["synchronize"]>>;
    try {
      transferStatus = await this.transferAccounts.synchronize(existing, input.status);
    } catch {
      throw new ServiceUnavailableException({
        code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED",
        message: "Le statut du compte de transfert de la caméra n’a pas pu être synchronisé.",
      });
    }

    const record = await this.repository.updateStatus(id, input.status, transferStatus);
    return this.presenter.present(record);
  }

  async resetTransferPassword(id: string): Promise<CameraTransferCredentials> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    if (!existing.transferAccount) {
      throw new NotFoundException({
        code: "CAMERA_TRANSFER_ACCOUNT_NOT_FOUND",
        message: "Cette caméra ne possède pas de compte de transfert.",
      });
    }

    try {
      return await this.transferAccounts.reset(id, existing.transferAccount);
    } catch {
      throw new ServiceUnavailableException({
        code: "CAMERA_TRANSFER_PASSWORD_RESET_FAILED",
        message: "Le mot de passe du compte de transfert n’a pas pu être réinitialisé.",
      });
    }
  }

  async portalList(clientId: string): Promise<PortalCameraItem[]> {
    const records = await this.repository.findPortalCameras(clientId);
    return records.map((record) => this.presenter.presentPortal(record));
  }

  /**
   * Transfert de propriété (CON-08, PC-9) : la caméra change de client, les images
   * de l'ancien propriétaire restent visibles 30 jours puis sont purgées par le
   * scheduler (export possible par HOMNET pendant la fenêtre).
   */
  async transferOwnership(
    actor: AuthUser,
    id: string,
    input: CameraTransferInput,
    meta: RequestMeta,
  ): Promise<CameraItem> {
    const camera = await this.repository.findDetail(id);
    if (!camera) throw this.notFound();
    if (!camera.clientId || camera.client?.status === "TERMINATED") {
      throw unprocessable(
        "CAMERA_NOT_ATTACHED",
        "Cette caméra n'est rattachée à aucun client actif.",
      );
    }
    if (camera.clientId === input.toClientId) {
      throw unprocessable(
        "CAMERA_TRANSFER_SAME_CLIENT",
        "La caméra appartient déjà à ce client.",
      );
    }
    const target = await this.repository.findClient(input.toClientId);
    if (!target) {
      throw new NotFoundException({
        code: "CLIENT_NOT_FOUND",
        message: "Le client destinataire est introuvable.",
      });
    }
    if (target.status !== "ACTIVE") {
      throw unprocessable(
        "CAMERA_TRANSFER_CLIENT_INACTIVE",
        "Le client destinataire doit être actif.",
      );
    }

    const transferredAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.cameraOwnershipTransfer.create({
        data: {
          cameraId: id,
          fromClientId: camera.clientId,
          toClientId: input.toClientId,
          performedById: actor.id,
          transferredAt,
          oldImagesDeleteAt: new Date(
            transferredAt.getTime() + OWNERSHIP_TRANSFER_GRACE_DAYS * DAY_MS,
          ),
          note: input.note ?? null,
        },
      });
      await tx.camera.update({ where: { id }, data: { clientId: input.toClientId } });
    });

    await this.audit.record({
      action: "camera.transfer",
      actor: actorOf(actor),
      meta,
      target: {
        type: "camera",
        id,
        label: `${camera.client?.name ?? ""} → ${target.name} · ${camera.name}`,
      },
      clientId: input.toClientId,
      metadata: {
        fromClientId: camera.clientId,
        oldImagesDeleteAt: new Date(
          transferredAt.getTime() + OWNERSHIP_TRANSFER_GRACE_DAYS * DAY_MS,
        ).toISOString(),
      },
    });

    const record = await this.repository.findDetail(id);
    if (!record) throw this.notFound();
    return this.presenter.present(record);
  }

  /** Historique des transferts de propriété d'une caméra (traçabilité PC-9). */
  async listTransfers(id: string): Promise<OwnershipTransferItem[]> {
    const camera = await this.repository.findDetail(id);
    if (!camera) throw this.notFound();
    const transfers = await this.prisma.cameraOwnershipTransfer.findMany({
      where: { cameraId: id },
      include: {
        fromClient: { select: { name: true } },
        toClient: { select: { name: true } },
      },
      orderBy: { transferredAt: "desc" },
    });
    return transfers.map((t) => ({
      id: t.id,
      cameraId: t.cameraId,
      fromClientId: t.fromClientId,
      fromClientName: t.fromClient?.name ?? null,
      toClientId: t.toClientId,
      toClientName: t.toClient.name,
      transferredAt: t.transferredAt.toISOString(),
      oldImagesDeleteAt: t.oldImagesDeleteAt.toISOString(),
      oldImagesDeletedAt: t.oldImagesDeletedAt?.toISOString() ?? null,
      note: t.note,
    }));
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

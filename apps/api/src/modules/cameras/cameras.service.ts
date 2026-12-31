import {
  OWNERSHIP_TRANSFER_OLD_IMAGES_DAYS,
  type CameraOwnershipTransferInput,
  type CameraOwnershipTransferItem,
  type CameraOwnershipTransferResult,
  type PortalFormerCameraItem,
} from "@camera-ftp/shared";
import {
  ConflictException,
  HttpStatus,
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
  CreateCameraInput,
  CreateCameraResult,
  PortalCameraItem,
  UpdateCameraInput,
} from "@camera-ftp/shared";
import { randomUUID } from "node:crypto";
import { AppException, conflict, notFound } from "../../common/errors";
import type { CameraStatus } from "@prisma/client";
import type { RequestMeta } from "../../common/request-meta";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { ClientSubscriptionsService } from "../subscriptions/client-subscriptions.service";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import type { CameraListInput, UpdateCameraRecord } from "./cameras.types";

@Injectable()
export class CamerasService {
  constructor(
    private readonly repository: CamerasRepository,
    private readonly presenter: CamerasPresenter,
    private readonly transferAccounts: CameraTransferAccountsService,
    private readonly audit: AuditService,
    private readonly subscriptions: ClientSubscriptionsService,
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

  async create(
    input: CreateCameraInput,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<CreateCameraResult> {
    const client = await this.repository.findClient(input.clientId);
    if (!client) {
      throw new NotFoundException({
        code: "CAMERA_CLIENT_NOT_FOUND",
        message: "Le client propriétaire est introuvable.",
      });
    }
    // Limite de caméras de l'offre (ABO-03) vérifiée avant de créer le compte de transfert.
    await this.subscriptions.assertCameraCapacity(client.id);

    const cameraId = randomUUID();
    const protocol = input.transferProtocol ?? "SFTP";
    let transferAccount: Awaited<ReturnType<CameraTransferAccountsService["provision"]>>;
    try {
      transferAccount = await this.transferAccounts.provision(
        cameraId,
        "PENDING",
        client.status,
        protocol,
      );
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
          protocol,
          captureIntervalSeconds: input.captureIntervalSeconds ?? 3,
        },
        transferAccount.record,
      );
      await this.audit.recordSafely({
        action: "camera.created",
        actor: actorOf(actor),
        meta,
        clientId: input.clientId,
        target: { type: "camera", id: cameraId, label: input.name },
        metadata: {
          serialNumber: normalizeSerial(input.serialNumber),
          protocol,
          clientName: client.name,
        },
      });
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

  async update(
    id: string,
    input: UpdateCameraInput,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<CameraItem> {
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

    // Le compte de transfert suit le protocole avant l'enregistrement : jamais de caméra
    // annoncée en FTPS dont le compte accepterait encore le FTP en clair.
    if (
      data.protocol !== undefined &&
      data.protocol !== existing.protocol &&
      existing.transferAccount
    ) {
      try {
        await this.transferAccounts.applyProtocol(id, existing.transferAccount, data.protocol);
      } catch {
        throw new ServiceUnavailableException({
          code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED",
          message: "Le protocole du compte de transfert de la caméra n’a pas pu être modifié.",
        });
      }
    }

    const record = await this.repository.update(id, data);
    await this.audit.recordSafely({
      action: "camera.updated",
      actor: actorOf(actor),
      meta,
      clientId: existing.clientId,
      target: { type: "camera", id, label: record.name },
      metadata: { fields: Object.keys(data) },
    });
    return this.presenter.present(record);
  }

  async changeStatus(
    id: string,
    input: CameraStatusUpdateInput,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<CameraItem> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    // Une caméra détachée remise en service compte de nouveau dans l'offre du client (ABO-03).
    if (existing.status === "DETACHED" && existing.clientId) {
      await this.subscriptions.assertCameraCapacity(existing.clientId);
    }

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
    await this.audit.recordSafely({
      action: "camera.status_changed",
      actor: actorOf(actor),
      meta,
      clientId: existing.clientId,
      target: { type: "camera", id, label: existing.name },
      metadata: { from: existing.status, to: input.status },
    });
    return this.presenter.present(record);
  }

  async resetTransferPassword(
    id: string,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<CameraTransferCredentials> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    if (!existing.transferAccount) {
      throw new NotFoundException({
        code: "CAMERA_TRANSFER_ACCOUNT_NOT_FOUND",
        message: "Cette caméra ne possède pas de compte de transfert.",
      });
    }

    let credentials: CameraTransferCredentials;
    try {
      credentials = await this.transferAccounts.reset(id, existing.transferAccount);
    } catch {
      throw new ServiceUnavailableException({
        code: "CAMERA_TRANSFER_PASSWORD_RESET_FAILED",
        message: "Le mot de passe du compte de transfert n’a pas pu être réinitialisé.",
      });
    }
    // Le mot de passe n'est jamais journalisé : seul le fait est tracé.
    await this.audit.recordSafely({
      action: "camera.transfer_password_reset",
      actor: actorOf(actor),
      meta,
      clientId: existing.clientId,
      target: { type: "camera", id, label: existing.name },
    });
    return credentials;
  }

  /**
   * Transfert de propriété (CAM-07, §6.4, PC-9) : opération dédiée, confirmée et historisée.
   * Les images reçues avant le transfert restent à l'ancien propriétaire jusqu'à leur
   * suppression (J+30) ; le nouveau ne les voit jamais. Le mot de passe de transfert est
   * renouvelé avant tout changement en base : en cas d'échec SFTPGo, rien n'est transféré.
   */
  async transferOwnership(
    id: string,
    input: CameraOwnershipTransferInput,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<CameraOwnershipTransferResult> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    if (existing.clientId === input.toClientId) {
      throw conflict("CAMERA_ALREADY_OWNED", "Cette caméra appartient déjà à ce client.");
    }
    const toClient = await this.repository.findClient(input.toClientId);
    if (!toClient) {
      throw notFound("CLIENT_NOT_FOUND", "Le client choisi est introuvable.");
    }
    if (toClient.status !== "ACTIVE") {
      throw conflict(
        "CLIENT_NOT_ACTIVE",
        "Une caméra ne peut être transférée qu’à un client actif.",
      );
    }
    await this.subscriptions.assertCameraCapacity(toClient.id);

    // Suspendue : elle le reste. Sinon, en attente de la première image chez le nouveau client.
    const status: CameraStatus = existing.status === "SUSPENDED" ? "SUSPENDED" : "PENDING";
    let rotation: Awaited<ReturnType<CameraTransferAccountsService["rotateForTransfer"]>> | null =
      null;
    if (existing.transferAccount) {
      try {
        rotation = await this.transferAccounts.rotateForTransfer(
          existing.transferAccount,
          status,
          toClient.status,
        );
      } catch {
        throw new AppException(
          "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED",
          "Le compte de transfert de la caméra n’a pas pu être renouvelé : la caméra n’a pas été transférée.",
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
    }

    const transferredAt = new Date();
    const oldImagesDeleteAt = new Date(
      transferredAt.getTime() + OWNERSHIP_TRANSFER_OLD_IMAGES_DAYS * 86_400_000,
    );
    const note = input.note?.trim() ? input.note.trim() : null;
    const { camera, transfer } = await this.repository.transferOwnership(
      {
        cameraId: id,
        transferredAt,
        fromClientId: existing.clientId,
        toClientId: toClient.id,
        performedById: actor.id,
        note,
        previousStatus: existing.status,
        status,
        transferStatus: rotation?.status,
        oldImagesDeleteAt,
      },
      (transaction, transferId) =>
        this.audit.record(
          {
            action: "camera.ownership_transferred",
            actor: actorOf(actor),
            meta,
            target: { type: "camera", id, label: existing.name },
            clientId: toClient.id,
            reason: note,
            metadata: {
              transferId,
              fromClientId: existing.clientId,
              fromClientName: existing.client?.name ?? null,
              toClientId: toClient.id,
              toClientName: toClient.name,
              oldImagesDeleteAt: oldImagesDeleteAt.toISOString(),
            },
          },
          transaction,
        ),
    );

    return {
      camera: this.presenter.present(camera),
      transfer: this.presenter.presentTransfer(transfer),
      transferAccount: rotation?.credentials ?? null,
    };
  }

  async listOwnershipTransfers(id: string): Promise<CameraOwnershipTransferItem[]> {
    const existing = await this.repository.findDetail(id);
    if (!existing) throw this.notFound();
    const records = await this.repository.listOwnershipTransfers(id);
    return records.map((record) => this.presenter.presentTransfer(record));
  }

  /** Caméras cédées dont les anciennes images restent visibles pour ce client (PC-9). */
  async portalFormerList(clientId: string): Promise<PortalFormerCameraItem[]> {
    const records = await this.repository.findFormerCameras(clientId, new Date());
    return records.map((record) => this.presenter.presentFormer(record));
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

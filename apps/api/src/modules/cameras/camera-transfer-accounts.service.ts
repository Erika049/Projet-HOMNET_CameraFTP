import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import type { CameraStatus, ClientStatus, TransferAccountStatus } from "@prisma/client";
import { randomBytes } from "node:crypto";
import type { CameraTransferCredentials } from "@camera-ftp/shared";
import { ClientLifecycleHooks } from "../clients/client-lifecycle.hooks";
import { CamerasRepository } from "./cameras.repository";
import type { CameraRecord, CreateTransferAccountRecord } from "./cameras.types";
import { SFTPGO_CONFIG, type SftpgoConfig } from "./sftpgo.config";
import { SftpgoGateway } from "./sftpgo.gateway";

export function createTransferUsername(): string {
  return `cam-${randomBytes(9).toString("hex")}`;
}

export function createTransferPassword(): string {
  return randomBytes(24).toString("base64url");
}

export function isTransferAccountEnabled(
  cameraStatus: CameraStatus,
  clientStatus: ClientStatus | null,
): boolean {
  return cameraStatus !== "SUSPENDED" && cameraStatus !== "DETACHED" && clientStatus === "ACTIVE";
}

@Injectable()
export class CameraTransferAccountsService implements OnModuleInit {
  private readonly logger = new Logger(CameraTransferAccountsService.name);

  constructor(
    @Inject(SFTPGO_CONFIG) private readonly config: SftpgoConfig,
    private readonly gateway: SftpgoGateway,
    private readonly repository: CamerasRepository,
    private readonly hooks: ClientLifecycleHooks,
  ) {}

  onModuleInit(): void {
    this.hooks.register({
      name: "cameras",
      onClientDisabled: (clientId) => this.synchronizeClient(clientId, "DEACTIVATED"),
      onClientReactivated: (clientId) => this.synchronizeClient(clientId, "ACTIVE"),
      onClientTerminated: (clientId) => this.synchronizeClient(clientId, "TERMINATED"),
    });
  }

  async provision(
    cameraId: string,
    cameraStatus: CameraStatus,
    clientStatus: ClientStatus,
  ): Promise<{
    record: CreateTransferAccountRecord;
    credentials: CameraTransferCredentials;
  }> {
    const credentials = {
      username: createTransferUsername(),
      password: createTransferPassword(),
      homeDir: `${this.config.cameraHomePrefix}/${cameraId}`,
    };
    const enabled = isTransferAccountEnabled(cameraStatus, clientStatus);

    await this.gateway.createCameraUser({ ...credentials, enabled });

    return {
      record: {
        username: credentials.username,
        homeDir: credentials.homeDir,
        status: enabled ? "ACTIVE" : "BLOCKED",
      },
      credentials,
    };
  }

  async synchronize(
    record: CameraRecord,
    cameraStatus: CameraStatus,
  ): Promise<TransferAccountStatus | undefined> {
    if (!record.transferAccount) return undefined;

    const enabled = isTransferAccountEnabled(cameraStatus, record.client?.status ?? null);
    await this.gateway.setUserEnabled(record.transferAccount.username, enabled);
    return enabled ? "ACTIVE" : "BLOCKED";
  }

  async synchronizeClient(clientId: string, clientStatus: ClientStatus): Promise<void> {
    const accounts = await this.repository.findTransferAccountsByClient(clientId);
    for (const account of accounts) {
      const enabled = isTransferAccountEnabled(account.cameraStatus, clientStatus);
      await this.gateway.setUserEnabled(account.username, enabled);
      await this.repository.updateTransferAccountStatus(
        account.cameraId,
        enabled ? "ACTIVE" : "BLOCKED",
      );
    }
  }

  async reset(
    cameraId: string,
    account: NonNullable<CameraRecord["transferAccount"]>,
  ): Promise<CameraTransferCredentials> {
    const credentials = {
      username: account.username,
      password: createTransferPassword(),
      homeDir: account.homeDir,
    };

    await this.gateway.resetPassword(account.username, credentials.password);
    try {
      await this.repository.markPasswordReset(cameraId);
    } catch {
      this.logger.warn("La date de réinitialisation du compte SFTPGo n’a pas pu être enregistrée.");
    }

    return credentials;
  }

  async remove(username: string): Promise<void> {
    try {
      await this.gateway.deleteUser(username);
    } catch {
      this.logger.warn(
        "Le compte SFTPGo n’a pas pu être supprimé après l’échec de création de la caméra.",
      );
    }
  }
}

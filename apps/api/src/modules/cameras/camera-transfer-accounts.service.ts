import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type {
  CameraStatus,
  ClientStatus,
  TransferAccountStatus,
  TransferProtocol,
} from "@prisma/client";
import { randomInt } from "node:crypto";
import type { CameraTransferCredentials } from "@camera-ftp/shared";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { readReceptionSettings } from "../../common/settings/reception-settings";
import { ClientLifecycleHooks } from "../clients/client-lifecycle.hooks";
import { CamerasRepository } from "./cameras.repository";
import type { CameraRecord, CreateTransferAccountRecord } from "./cameras.types";
import { SFTPGO_CONFIG, type SftpgoConfig } from "./sftpgo.config";
import { SftpgoGateway } from "./sftpgo.gateway";

/**
 * Identifiants saisis à la main dans l'interface des caméras, dont les champs FTP sont courts
 * (16 caractères sur les Hikvision de référence) : alphabets sans symbole ni caractère ambigu
 * (0/O/o, 1/l/I), tirage uniforme (randomInt) par le générateur cryptographique.
 */
const USERNAME_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export const TRANSFER_USERNAME_LENGTH = 12;
export const TRANSFER_PASSWORD_LENGTH = 16;

function randomString(alphabet: string, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** « cam » + 9 caractères (≈ 45 bits) : opaque, sans lien avec le numéro de série. */
export function createTransferUsername(): string {
  return `cam${randomString(USERNAME_ALPHABET, TRANSFER_USERNAME_LENGTH - 3)}`;
}

/** 16 caractères (≈ 93 bits) parmi majuscules, minuscules et chiffres. */
export function createTransferPassword(): string {
  return randomString(PASSWORD_ALPHABET, TRANSFER_PASSWORD_LENGTH);
}

export function isTransferAccountEnabled(
  cameraStatus: CameraStatus,
  clientStatus: ClientStatus | null,
): boolean {
  return cameraStatus !== "SUSPENDED" && cameraStatus !== "DETACHED" && clientStatus === "ACTIVE";
}

@Injectable()
export class CameraTransferAccountsService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(CameraTransferAccountsService.name);

  constructor(
    @Inject(SFTPGO_CONFIG) private readonly config: SftpgoConfig,
    private readonly gateway: SftpgoGateway,
    private readonly repository: CamerasRepository,
    private readonly hooks: ClientLifecycleHooks,
    private readonly settings: PlatformSettingsService,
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
    protocol: TransferProtocol,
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
    const { maxFileSizeBytes } = await readReceptionSettings(this.settings);

    await this.gateway.createCameraUser({
      ...credentials,
      cameraId,
      enabled,
      maxUploadFileSize: maxFileSizeBytes,
      protocol,
    });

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

  /**
   * Au démarrage, réaligne les comptes existants (taille maximale, protocole, stockage MinIO)
   * : comptes créés avant ces réglages, ou mise à jour précédente interrompue. Non bloquant.
   */
  onApplicationBootstrap(): void {
    void this.alignAccounts().then(
      ({ failed }) => {
        if (failed > 0) this.logger.warn(`${failed} compte(s) SFTPGo non alignés.`);
      },
      () => this.logger.warn("Comptes SFTPGo non vérifiés au démarrage."),
    );
  }

  /**
   * Applique au compte le protocole choisi dans l'administration (FTP, FTPS ou SFTP) : les
   * sessions ouvertes sont fermées pour que la caméra se reconnecte avec les nouvelles règles.
   */
  async applyProtocol(
    cameraId: string,
    account: NonNullable<CameraRecord["transferAccount"]>,
    protocol: TransferProtocol,
  ): Promise<void> {
    const { maxFileSizeBytes } = await readReceptionSettings(this.settings);
    await this.gateway.alignCameraUser({
      username: account.username,
      cameraId,
      maxUploadFileSize: maxFileSizeBytes,
      protocol,
    });
  }

  /** Applique taille maximale, protocole et stockage MinIO à tous les comptes. */
  async alignAccounts(): Promise<{ updated: number; failed: number }> {
    const { maxFileSizeBytes } = await readReceptionSettings(this.settings);
    const accounts = await this.repository.listTransferAccounts();
    let updated = 0;
    let failed = 0;
    for (const { username, cameraId, protocol } of accounts) {
      try {
        const aligned = await this.gateway.alignCameraUser({
          username,
          cameraId,
          maxUploadFileSize: maxFileSizeBytes,
          protocol,
        });
        if (aligned) updated += 1;
      } catch {
        failed += 1;
      }
    }
    return { updated, failed };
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

  /**
   * Transfert de propriété (CAM-07) : nouveau mot de passe, compte activé ou bloqué selon le
   * nouvel état, et sessions ouvertes fermées. L'ancien propriétaire, qui connaissait l'ancien
   * mot de passe, ne peut plus déposer d'images chez le nouveau.
   */
  async rotateForTransfer(
    account: NonNullable<CameraRecord["transferAccount"]>,
    cameraStatus: CameraStatus,
    clientStatus: ClientStatus,
  ): Promise<{ credentials: CameraTransferCredentials; status: TransferAccountStatus }> {
    const credentials = {
      username: account.username,
      password: createTransferPassword(),
      homeDir: account.homeDir,
    };
    const enabled = isTransferAccountEnabled(cameraStatus, clientStatus);
    await this.gateway.resetPassword(account.username, credentials.password);
    await this.gateway.setUserEnabled(account.username, enabled);
    if (enabled) await this.gateway.closeConnections(account.username);
    return { credentials, status: enabled ? "ACTIVE" : "BLOCKED" };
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

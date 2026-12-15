import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type { CameraStatus, ClientStatus, TransferAccountStatus } from "@prisma/client";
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
      enabled,
      maxUploadFileSize: maxFileSizeBytes,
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
   * Au démarrage, réaligne les comptes existants sur la taille maximale en vigueur (comptes
   * créés avant le réglage, ou mise à jour précédente interrompue). Sans effet bloquant.
   */
  onApplicationBootstrap(): void {
    void this.applyUploadLimit().then(
      ({ failed }) => {
        if (failed > 0)
          this.logger.warn(`Limite de taille non appliquée à ${failed} compte(s) SFTPGo.`);
      },
      () => this.logger.warn("Limite de taille SFTPGo non vérifiée au démarrage."),
    );
  }

  /** Applique la taille maximale de réception en vigueur à tous les comptes de transfert. */
  async applyUploadLimit(): Promise<{ updated: number; failed: number }> {
    const { maxFileSizeBytes } = await readReceptionSettings(this.settings);
    const usernames = await this.repository.listTransferAccountUsernames();
    let updated = 0;
    let failed = 0;
    for (const username of usernames) {
      try {
        if (await this.gateway.setMaxUploadFileSize(username, maxFileSizeBytes)) updated += 1;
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

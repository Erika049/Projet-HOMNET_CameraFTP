import { Inject, Injectable } from "@nestjs/common";
import { SFTPGO_CONFIG, type SftpgoConfig } from "./sftpgo.config";

const CAMERA_PERMISSIONS = ["list", "upload", "overwrite", "create_dirs"];

type SftpgoUser = {
  username: string;
  status: number;
  home_dir: string;
  permissions: Record<string, string[]>;
  [key: string]: unknown;
};

type SftpgoToken = {
  access_token: string;
  expires_at?: string;
};

export type CreateSftpgoUserInput = {
  username: string;
  password: string;
  homeDir: string;
  enabled: boolean;
  /** Taille maximale d'un fichier déposé, en octets (filtre SFTPGo, premier rempart). */
  maxUploadFileSize: number;
};

export class SftpgoError extends Error {
  constructor(
    readonly operation: string,
    readonly statusCode?: number,
  ) {
    super(
      statusCode
        ? `SFTPGo a refusé l’opération ${operation} (${statusCode}).`
        : `SFTPGo est indisponible pour l’opération ${operation}.`,
    );
    this.name = "SftpgoError";
  }
}

@Injectable()
export class SftpgoGateway {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(@Inject(SFTPGO_CONFIG) private readonly config: SftpgoConfig) {}

  async createCameraUser(input: CreateSftpgoUserInput): Promise<void> {
    await this.request("/api/v2/users", "création du compte", {
      method: "POST",
      body: {
        username: input.username,
        password: input.password,
        status: input.enabled ? 1 : 0,
        home_dir: input.homeDir,
        permissions: { "/": CAMERA_PERMISSIONS },
        filters: { max_upload_file_size: input.maxUploadFileSize },
      },
      parseResponse: false,
    });
  }

  async setUserEnabled(username: string, enabled: boolean): Promise<void> {
    await this.updateUser(username, { status: enabled ? 1 : 0 }, "mise à jour du statut");
  }

  /**
   * Applique la taille maximale de dépôt au compte. Les autres filtres du compte sont conservés.
   * Retourne false si le compte n'existe pas (rien à appliquer).
   */
  async setMaxUploadFileSize(username: string, bytes: number): Promise<boolean> {
    const user = await this.getUser(username);
    if (!user) return false;
    const filters = (user.filters as Record<string, unknown> | undefined) ?? {};
    if (filters.max_upload_file_size === bytes) return true;
    await this.request(`/api/v2/users/${encodeURIComponent(username)}`, "limite de taille", {
      method: "PUT",
      body: { ...user, filters: { ...filters, max_upload_file_size: bytes } },
    });
    return true;
  }

  async resetPassword(username: string, password: string): Promise<void> {
    await this.updateUser(username, { password }, "réinitialisation du mot de passe");
  }

  async deleteUser(username: string): Promise<void> {
    try {
      await this.request(`/api/v2/users/${encodeURIComponent(username)}`, "suppression", {
        method: "DELETE",
      });
    } catch (error) {
      if (error instanceof SftpgoError && error.statusCode === 404) return;
      throw error;
    }
  }

  async getUser(username: string): Promise<SftpgoUser | null> {
    try {
      return (await this.request(
        `/api/v2/users/${encodeURIComponent(username)}`,
        "lecture du compte",
      )) as SftpgoUser;
    } catch (error) {
      if (error instanceof SftpgoError && error.statusCode === 404) return null;
      throw error;
    }
  }

  private async updateUser(
    username: string,
    changes: Record<string, unknown>,
    operation: string,
  ): Promise<void> {
    const user = await this.getUser(username);
    if (!user) throw new SftpgoError(operation, 404);
    await this.request(`/api/v2/users/${encodeURIComponent(username)}`, operation, {
      method: "PUT",
      body: { ...user, ...changes },
    });
  }

  private async request(
    path: string,
    operation: string,
    options: { method?: string; body?: unknown; parseResponse?: boolean } = {},
    retried = false,
  ): Promise<unknown> {
    const token = await this.getToken();
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        method: options.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch {
      throw new SftpgoError(operation);
    }

    if (response.status === 401 && !retried) {
      this.token = null;
      return this.request(path, operation, options, true);
    }
    if (!response.ok) throw new SftpgoError(operation, response.status);
    if (response.status === 204) return null;
    if (options.parseResponse === false) {
      await response.text();
      return null;
    }

    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new SftpgoError(operation);
    }
  }

  private async getToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) {
      return this.token.value;
    }

    const credentials = Buffer.from(
      `${this.config.adminUser}:${this.config.adminPassword}`,
    ).toString("base64");
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}/api/v2/token`, {
        method: "GET",
        headers: { Authorization: `Basic ${credentials}` },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch {
      throw new SftpgoError("authentification");
    }
    if (!response.ok) throw new SftpgoError("authentification", response.status);

    let payload: SftpgoToken;
    try {
      payload = (await response.json()) as SftpgoToken;
    } catch {
      throw new SftpgoError("authentification");
    }
    if (typeof payload.access_token !== "string") throw new SftpgoError("authentification");

    const expiresAt = payload.expires_at ? Date.parse(payload.expires_at) : Number.NaN;
    this.token = {
      value: payload.access_token,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 5 * 60_000,
    };
    return this.token.value;
  }
}

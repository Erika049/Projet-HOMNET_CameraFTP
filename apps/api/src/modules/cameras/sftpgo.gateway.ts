import { Inject, Injectable } from "@nestjs/common";
import { incomingCameraPrefix } from "@camera-ftp/shared";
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
  /** Caméra du compte : ses dépôts sont écrits sous incoming/<caméra>/ dans MinIO. */
  cameraId: string;
  username: string;
  password: string;
  homeDir: string;
  enabled: boolean;
  /** Taille maximale d'un fichier déposé, en octets (filtre SFTPGo, premier rempart). */
  maxUploadFileSize: number;
};

/** Appel de l'API par SFTPGo à chaque dépôt d'une caméra (ingestion, CAM-03). */
export type UploadHookInput = {
  /** Adresse de l'API vue depuis SFTPGo (conteneur Docker). */
  endpoint: string;
  /** Mot de passe de l'appel (authentification HTTP Basic), stocké chiffré par SFTPGo. */
  secret: string;
};

export const UPLOAD_HOOK_ACTION = "camera-ftp-ingestion";
export const UPLOAD_HOOK_RULE = "camera-ftp-ingestion-upload";
export const UPLOAD_HOOK_USERNAME = "sftpgo";

/**
 * Données de l'événement, en paramètres d'URL : SFTPGo les encode (un nom de fichier ne peut
 * pas injecter d'autres champs, ce que permettrait un corps JSON construit par substitution).
 */
const UPLOAD_HOOK_QUERY = [
  ["uid", "{{.UID}}"],
  ["event", "{{.Event}}"],
  ["status", "{{.Status}}"],
  ["username", "{{.Name}}"],
  ["virtualPath", "{{.VirtualPath}}"],
  ["fsPath", "{{.FsPath}}"],
  ["fileSize", "{{.FileSize}}"],
  ["protocol", "{{.Protocol}}"],
  ["timestamp", "{{.Timestamp}}"],
  ["error", "{{.ErrorString}}"],
].map(([key, value]) => ({ key, value }));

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
        filesystem: this.cameraFilesystem(input.cameraId),
      },
      parseResponse: false,
    });
  }

  async setUserEnabled(username: string, enabled: boolean): Promise<void> {
    await this.updateUser(username, { status: enabled ? 1 : 0 }, "mise à jour du statut");
    // Un compte suspendu ne doit plus déposer, même par une session déjà ouverte.
    if (!enabled) await this.closeConnections(username);
  }

  /**
   * Aligne un compte caméra sur la configuration en vigueur : taille maximale de dépôt et
   * stockage MinIO de la caméra (comptes créés avant ces réglages). Les autres filtres sont
   * conservés ; rien n'est envoyé si le compte est déjà aligné. Retourne false si le compte
   * n'existe pas.
   */
  async alignCameraUser(
    username: string,
    cameraId: string,
    maxUploadFileSize: number,
  ): Promise<boolean> {
    const user = await this.getUser(username);
    if (!user) return false;
    const filters = (user.filters as Record<string, unknown> | undefined) ?? {};
    const filesystem = this.cameraFilesystem(cameraId);
    const storageChanged = !this.sameStorage(user, filesystem);
    if (filters.max_upload_file_size === maxUploadFileSize && !storageChanged) return true;
    await this.request(`/api/v2/users/${encodeURIComponent(username)}`, "alignement du compte", {
      method: "PUT",
      body: {
        ...user,
        filters: { ...filters, max_upload_file_size: maxUploadFileSize },
        filesystem,
      },
    });
    // SFTPGo garde le stockage d'une session jusqu'à sa fin, et une caméra reste connectée en
    // permanence : on ferme ses sessions pour qu'elle se reconnecte sur le nouveau stockage.
    if (storageChanged) await this.closeConnections(username);
    return true;
  }

  /** Ferme les sessions FTP/SFTP ouvertes d'un compte (la caméra se reconnecte d'elle-même). */
  async closeConnections(username: string): Promise<number> {
    const connections = (await this.request("/api/v2/connections", "lecture des connexions")) as {
      connection_id: string;
      username: string;
    }[];
    let closed = 0;
    for (const connection of connections.filter((c) => c.username === username)) {
      try {
        await this.request(
          `/api/v2/connections/${encodeURIComponent(connection.connection_id)}`,
          "fermeture de connexion",
          { method: "DELETE" },
        );
        closed += 1;
      } catch (error) {
        // Session terminée entre la lecture et la fermeture.
        if (!(error instanceof SftpgoError && error.statusCode === 404)) throw error;
      }
    }
    return closed;
  }

  /** Dépôts écrits directement dans MinIO, sous incoming/<caméra>/ (ADR-0013). */
  private cameraFilesystem(cameraId: string) {
    const { storage } = this.config;
    return {
      provider: 1,
      s3config: {
        bucket: storage.bucket,
        region: storage.region,
        endpoint: storage.endpoint,
        access_key: storage.accessKey,
        access_secret: { status: "Plain", payload: storage.secretKey },
        force_path_style: true,
        key_prefix: incomingCameraPrefix(cameraId),
      },
    };
  }

  private sameStorage(user: SftpgoUser, expected: ReturnType<SftpgoGateway["cameraFilesystem"]>) {
    const current = user.filesystem as
      { provider?: number; s3config?: Record<string, unknown> } | undefined;
    const s3 = current?.s3config ?? {};
    return (
      current?.provider === expected.provider &&
      s3.bucket === expected.s3config.bucket &&
      s3.region === expected.s3config.region &&
      s3.endpoint === expected.s3config.endpoint &&
      s3.access_key === expected.s3config.access_key &&
      s3.key_prefix === expected.s3config.key_prefix
    );
  }

  /**
   * Crée ou met à jour l'action HTTP et la règle qui préviennent l'API de chaque dépôt (réussi,
   * en erreur ou refusé pour la taille) sur un compte caméra (`cam*`). Idempotent.
   */
  async ensureUploadHook(input: UploadHookInput): Promise<void> {
    await this.upsert("/api/v2/eventactions", UPLOAD_HOOK_ACTION, "action de dépôt", {
      name: UPLOAD_HOOK_ACTION,
      description: "Camera FTP : signale chaque dépôt de caméra à l'API (ingestion).",
      type: 1,
      options: {
        http_config: {
          endpoint: input.endpoint,
          method: "POST",
          timeout: 10,
          username: UPLOAD_HOOK_USERNAME,
          password: { status: "Plain", payload: input.secret },
          query_parameters: UPLOAD_HOOK_QUERY,
        },
      },
    });
    await this.upsert("/api/v2/eventrules", UPLOAD_HOOK_RULE, "règle de dépôt", {
      name: UPLOAD_HOOK_RULE,
      description: "Camera FTP : dépôts des comptes caméra (cam*).",
      status: 1,
      trigger: 1,
      conditions: {
        fs_events: ["upload"],
        options: { names: [{ pattern: "cam*" }], event_statuses: [1, 2, 3] },
      },
      // Asynchrone : la caméra n'attend jamais l'API.
      actions: [{ name: UPLOAD_HOOK_ACTION, order: 1, relation_options: { execute_sync: false } }],
    });
  }

  private async upsert(
    collection: string,
    name: string,
    operation: string,
    body: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.request(`${collection}/${encodeURIComponent(name)}`, operation, {
        method: "PUT",
        body,
      });
    } catch (error) {
      if (!(error instanceof SftpgoError && error.statusCode === 404)) throw error;
      await this.request(collection, operation, { method: "POST", body, parseResponse: false });
    }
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

  /**
   * Crée ou met à jour l'action HTTP et la règle qui préviennent l'API de chaque dépôt (réussi,
   * en erreur ou refusé pour la taille) sur un compte caméra (`cam*`). Idempotent.
   */
  async ensureUploadHook(input: UploadHookInput): Promise<void> {
    await this.upsert("/api/v2/eventactions", UPLOAD_HOOK_ACTION, "action de dépôt", {
      name: UPLOAD_HOOK_ACTION,
      description: "Camera FTP : signale chaque dépôt de caméra à l'API (ingestion).",
      type: 1,
      options: {
        http_config: {
          endpoint: input.endpoint,
          method: "POST",
          timeout: 10,
          username: UPLOAD_HOOK_USERNAME,
          password: { status: "Plain", payload: input.secret },
          query_parameters: UPLOAD_HOOK_QUERY,
        },
      },
    });
    await this.upsert("/api/v2/eventrules", UPLOAD_HOOK_RULE, "règle de dépôt", {
      name: UPLOAD_HOOK_RULE,
      description: "Camera FTP : dépôts des comptes caméra (cam*).",
      status: 1,
      trigger: 1,
      conditions: {
        fs_events: ["upload"],
        options: { names: [{ pattern: "cam*" }], event_statuses: [1, 2, 3] },
      },
      // Asynchrone : la caméra n'attend jamais l'API.
      actions: [{ name: UPLOAD_HOOK_ACTION, order: 1, relation_options: { execute_sync: false } }],
    });
  }

  private async upsert(
    collection: string,
    name: string,
    operation: string,
    body: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.request(`${collection}/${encodeURIComponent(name)}`, operation, {
        method: "PUT",
        body,
      });
    } catch (error) {
      if (!(error instanceof SftpgoError && error.statusCode === 404)) throw error;
      await this.request(collection, operation, { method: "POST", body, parseResponse: false });
    }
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

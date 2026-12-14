import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { hasPermission } from "@camera-ftp/shared";
import { Client as MinioClient } from "minio";
import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";
import { notFound } from "../../common/errors";
import { RedisService } from "../../common/redis/redis.service";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { RequestMeta } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "./auth.decorators";

export type FileKind = "image" | "thumbnail" | "video" | "export";

export interface DownloadLinkInput {
  /** Client propriétaire de la ressource, lu en base par le module appelant. */
  clientId: string;
  /** Clé de l'objet dans le bucket privé, toujours sous le préfixe de l'espace du client. */
  objectKey: string;
  storagePrefix: string;
  filename: string;
  kind: FileKind;
  /** Identifiant métier pour l'audit (image, vidéo, export). */
  resourceId: string;
  /** `inline` pour l'affichage dans la galerie, `attachment` pour un téléchargement. */
  disposition?: "inline" | "attachment";
}

interface StoredLink {
  clientId: string;
  objectKey: string;
  filename: string;
  kind: FileKind;
  resourceId: string;
  userId: string;
  disposition: "inline" | "attachment";
}

export interface DownloadLink {
  url: string;
  expiresAt: string;
}

/**
 * Contrôle d'accès aux images, vidéos et exports (IAM-08, §12.1, §12.2, REC-012).
 *
 * Règles :
 * - aucune ressource publique : le bucket est privé et le navigateur ne voit jamais MinIO ;
 * - les droits sont vérifiés à l'émission du lien ET à chaque téléchargement ;
 * - un lien est temporaire (5 min par défaut), personnel (lié à l'utilisateur) et révocable
 *   (désactivation ou résiliation d'un client) ;
 * - la ressource d'un autre client répond 404, jamais 403, pour ne pas révéler son existence.
 *
 * Usage par les modules images, vidéos et exports :
 *   const scope = this.fileAccess.clientScope(user);            // filtre Prisma
 *   this.fileAccess.assertClientAccess(user, image.clientId);   // contrôle de propriété
 *   return this.fileAccess.issueDownloadLink(user, {...}, meta); // lien temporaire
 */
@Injectable()
export class FileAccessService implements OnModuleInit {
  private minio!: MinioClient;

  constructor(
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly settings: PlatformSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.minio = new MinioClient({
      endPoint: this.config.MINIO_ENDPOINT,
      port: this.config.MINIO_PORT,
      useSSL: this.config.MINIO_USE_SSL,
      accessKey: this.config.MINIO_ACCESS_KEY,
      secretKey: this.config.MINIO_SECRET_KEY,
    });
  }

  /** Filtre à appliquer à toute requête sur des données client : `{ clientId }` pour un client. */
  clientScope(user: AuthUser): { clientId?: string } {
    if (user.role === "CLIENT")
      return { clientId: user.clientId ?? "00000000-0000-0000-0000-000000000000" };
    return {};
  }

  canAccessClient(user: AuthUser, clientId: string): boolean {
    if (user.role === "CLIENT") return user.clientId === clientId;
    return hasPermission(user.role, "clients.read");
  }

  assertClientAccess(
    user: AuthUser,
    clientId: string | null | undefined,
    resource = "Ressource",
  ): void {
    if (!clientId || !this.canAccessClient(user, clientId)) {
      throw notFound("RESOURCE_NOT_FOUND", `${resource} introuvable.`);
    }
  }

  async issueDownloadLink(
    user: AuthUser,
    input: DownloadLinkInput,
    meta: RequestMeta,
  ): Promise<DownloadLink> {
    if (
      !this.canAccessClient(user, input.clientId) ||
      !isUnderPrefix(input.objectKey, input.storagePrefix)
    ) {
      await this.audit.recordSafely({
        action: "file.access_denied",
        actor: actorOf(user),
        meta,
        result: "FAILURE",
        target: { type: input.kind, id: input.resourceId },
        clientId: user.clientId,
      });
      throw notFound("RESOURCE_NOT_FOUND", "Fichier introuvable.");
    }
    const token = randomBytes(24).toString("base64url");
    const ttl = await this.settings.getNumber(
      "security.download_link_ttl_seconds",
      this.config.DOWNLOAD_LINK_TTL_SECONDS,
    );
    const link: StoredLink = {
      clientId: input.clientId,
      objectKey: input.objectKey,
      filename: sanitizeFilename(input.filename),
      kind: input.kind,
      resourceId: input.resourceId,
      userId: user.id,
      disposition: input.disposition ?? "attachment",
    };
    await this.redis.setJson(this.linkKey(token), link, ttl);
    await this.redis.client
      .multi()
      .sadd(this.clientSetKey(input.clientId), token)
      .expire(this.clientSetKey(input.clientId), ttl * 2)
      .exec();

    // L'affichage en galerie n'est pas audité image par image ; les téléchargements le sont.
    if (link.disposition === "attachment") {
      await this.audit.recordSafely({
        action: "file.link_issued",
        actor: actorOf(user),
        meta,
        target: { type: input.kind, id: input.resourceId, label: link.filename },
        clientId: input.clientId,
      });
    }
    return {
      url: `/api/v1/files/${token}`,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /** Résout un lien pour l'utilisateur courant. Renvoie null s'il est expiré, révoqué ou pas à lui. */
  async resolve(user: AuthUser, token: string): Promise<StoredLink | null> {
    if (!/^[\w-]{20,64}$/.test(token)) return null;
    const link = await this.redis.getJson<StoredLink>(this.linkKey(token));
    if (!link || link.userId !== user.id || !this.canAccessClient(user, link.clientId)) return null;
    return link;
  }

  async open(link: StoredLink): Promise<{ stream: Readable; size: number; contentType: string }> {
    const stat = await this.minio.statObject(this.config.MINIO_BUCKET, link.objectKey);
    const stream = await this.minio.getObject(this.config.MINIO_BUCKET, link.objectKey);
    const contentType =
      (stat.metaData?.["content-type"] as string | undefined) ?? "application/octet-stream";
    return { stream, size: stat.size, contentType };
  }

  async recordDownload(user: AuthUser, link: StoredLink, meta: RequestMeta): Promise<void> {
    if (link.disposition !== "attachment") return;
    await this.audit.recordSafely({
      action: "file.download",
      actor: actorOf(user),
      meta,
      target: { type: link.kind, id: link.resourceId, label: link.filename },
      clientId: link.clientId,
    });
  }

  /** Révoque tous les liens en cours d'un client (désactivation, résiliation). */
  async revokeClientLinks(clientId: string): Promise<number> {
    const setKey = this.clientSetKey(clientId);
    const tokens = await this.redis.client.smembers(setKey);
    if (tokens.length) await this.redis.client.del(...tokens.map((t) => this.linkKey(t)));
    await this.redis.client.del(setKey);
    return tokens.length;
  }

  private linkKey(token: string): string {
    return `dl:${token}`;
  }

  private clientSetKey(clientId: string): string {
    return `dl:client:${clientId}`;
  }
}

export function isUnderPrefix(objectKey: string, prefix: string): boolean {
  if (!prefix || objectKey.includes("..") || objectKey.startsWith("/")) return false;
  const normalized = prefix.endsWith("/") ? prefix : `${prefix}/`;
  return objectKey.startsWith(normalized);
}

export function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\r\n]+/g, "_").trim();
  return cleaned.slice(0, 150) || "fichier";
}

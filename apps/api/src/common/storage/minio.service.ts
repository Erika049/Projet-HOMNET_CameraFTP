import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Client as MinioClient } from "minio";
import type { Readable } from "node:stream";

/**
 * Accès au stockage objet MinIO. Les buckets sont privés : aucun objet n'est
 * jamais exposé publiquement, les téléchargements passent par des URL signées.
 */
@Injectable()
export class MinioService implements OnModuleInit {
  private readonly logger = new Logger(MinioService.name);
  private client!: MinioClient;
  readonly bucket = process.env.MINIO_BUCKET ?? "cameraftp";

  onModuleInit(): void {
    this.client = new MinioClient({
      endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
      port: Number(process.env.MINIO_PORT ?? 9000),
      useSSL: process.env.MINIO_USE_SSL === "true",
      accessKey: process.env.MINIO_ACCESS_KEY ?? "",
      secretKey: process.env.MINIO_SECRET_KEY ?? "",
      region: process.env.MINIO_REGION ?? "us-east-1",
    });
  }

  /** Supprime un objet du bucket. Ignore l'absence de l'objet. */
  async removeObject(objectKey: string): Promise<void> {
    try {
      await this.client.removeObject(this.bucket, objectKey);
    } catch (error) {
      this.logger.warn(`Suppression MinIO impossible pour ${objectKey}`, error);
    }
  }

  /**
   * Supprime définitivement des objets, par lots de 1 000 (limite S3). Contrairement à
   * `removeObject`, un échec est signalé : une purge ne retire jamais une ligne en base tant que
   * son fichier n'est pas supprimé. Un objet déjà absent n'est pas un échec.
   */
  async removeObjectsOrThrow(objectKeys: readonly string[]): Promise<void> {
    for (let i = 0; i < objectKeys.length; i += 1000) {
      const batch = objectKeys.slice(i, i + 1000);
      const results = await this.client.removeObjects(this.bucket, [...batch]);
      const failed = results.filter((r) => r?.Error && r.Error.Code !== "NoSuchKey");
      if (failed.length > 0) {
        const first = failed[0]?.Error;
        throw new Error(
          `${failed.length} objet(s) non supprimé(s) dans MinIO (${first?.Key ?? "?"} : ${first?.Code ?? "erreur"}).`,
        );
      }
    }
  }

  /** Objets d'un préfixe avec leur date de dépôt (purges). */
  async *listObjects(prefix: string): AsyncGenerator<{ key: string; lastModified: Date }> {
    const stream = this.client.listObjectsV2(this.bucket, prefix, true);
    for await (const obj of stream) {
      if (obj.name && obj.lastModified) yield { key: obj.name, lastModified: obj.lastModified };
    }
  }

  /** Télécharge un objet en mémoire (traitements internes : compression, exports). */
  async getObjectBuffer(objectKey: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.bucket, objectKey);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  /** Ouvre un objet en lecture continue (archives d'export : sans tout charger en mémoire). */
  getObjectStream(objectKey: string): Promise<Readable> {
    return this.client.getObject(this.bucket, objectKey);
  }

  /** Dépose un flux de taille inconnue (envoi en plusieurs parties). */
  async putObjectStream(objectKey: string, body: Readable, contentType: string): Promise<void> {
    await this.client.putObject(this.bucket, objectKey, body, undefined, {
      "Content-Type": contentType,
    });
  }

  /** Dépose un objet dans le bucket privé. */
  async putObject(objectKey: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.putObject(this.bucket, objectKey, body, body.length, {
      "Content-Type": contentType,
    });
  }

  /** Vérifie que le bucket est joignable (supervision). */
  async ping(): Promise<boolean> {
    try {
      return await this.client.bucketExists(this.bucket);
    } catch {
      return false;
    }
  }

  /** Volume total des objets du bucket (supervision), plafonné à 100 000 objets. */
  async usageBytes(): Promise<number> {
    let total = 0;
    let count = 0;
    const stream = this.client.listObjectsV2(this.bucket, "", true);
    for await (const obj of stream) {
      total += obj.size ?? 0;
      if (++count >= 100_000) break;
    }
    return total;
  }

  /** URL pré-signée de courte durée pour un téléchargement protégé. */
  async presignedGetUrl(objectKey: string, expirySeconds = 300): Promise<string> {
    return this.client.presignedGetObject(this.bucket, objectKey, expirySeconds);
  }
}

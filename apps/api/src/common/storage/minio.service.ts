import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Client as MinioClient } from "minio";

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

  /** Télécharge un objet en mémoire (traitements internes : compression, exports). */
  async getObjectBuffer(objectKey: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.bucket, objectKey);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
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

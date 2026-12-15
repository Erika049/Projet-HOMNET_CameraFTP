import { Injectable } from "@nestjs/common";
import type { DownloadLink } from "@camera-ftp/shared";
import { Client } from "minio";
import type { Readable } from "node:stream";

const DEFAULT_URL_EXPIRY_SECONDS = 3_600;

@Injectable()
export class MinioStorageService {
  private readonly client = new Client({
    endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
    port: Number(process.env.MINIO_PORT ?? 9000),
    useSSL: process.env.MINIO_USE_SSL === "true",
    accessKey: process.env.MINIO_ACCESS_KEY ?? "",
    secretKey: process.env.MINIO_SECRET_KEY ?? "",
    // Région explicite : sans elle, chaque signature d'URL interroge MinIO pour la connaître
    // (getBucketRegion) et échoue si le serveur est injoignable.
    region: process.env.MINIO_REGION ?? "us-east-1",
  });

  private readonly bucket = process.env.MINIO_BUCKET ?? "cameraftp";
  private readonly expirySeconds = DEFAULT_URL_EXPIRY_SECONDS;

  async playbackUrl(storageKey: string): Promise<string> {
    return this.client.presignedGetObject(this.bucket, storageKey, this.expirySeconds);
  }

  async downloadLink(storageKey: string, fileName: string): Promise<DownloadLink> {
    const url = await this.client.presignedGetObject(this.bucket, storageKey, this.expirySeconds, {
      "response-content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    });

    return {
      url,
      fileName,
      expiresAt: new Date(Date.now() + this.expirySeconds * 1_000).toISOString(),
    };
  }

  getObject(storageKey: string): Promise<Readable> {
    return this.client.getObject(this.bucket, storageKey);
  }

  async putObject(storageKey: string, content: Buffer, contentType: string): Promise<void> {
    await this.client.putObject(this.bucket, storageKey, content, content.length, {
      "Content-Type": contentType,
    });
  }
}

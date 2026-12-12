import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Client } from "minio";
import type { TimelapseObjectStorage } from "../queues/timelapse/timelapse.processor";

export class MinioObjectStorage implements TimelapseObjectStorage {
  constructor(
    private readonly client: Client,
    private readonly bucket: string,
    private readonly region: string,
  ) {}

  async ensureBucket(): Promise<void> {
    const exists = await this.client.bucketExists(this.bucket);
    if (!exists) {
      await this.client.makeBucket(this.bucket, this.region);
    }
  }

  async downloadObject(objectKey: string, destinationPath: string): Promise<void> {
    const source = await this.client.getObject(this.bucket, objectKey);
    await pipeline(source, createWriteStream(destinationPath));
  }

  async uploadFile(sourcePath: string, objectKey: string, contentType: string): Promise<void> {
    await this.client.fPutObject(this.bucket, objectKey, sourcePath, {
      "Content-Type": contentType,
    });
  }
}

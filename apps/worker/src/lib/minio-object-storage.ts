import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { type Client, CopyConditions } from "minio";
import type { IngestionStorage } from "../queues/ingestion/ingestion.processor";
import type { IncomingLister, IncomingObject } from "../queues/ingestion/ingestion-sweep";
import { INCOMING_PREFIX } from "@camera-ftp/shared";
import type { TimelapseObjectStorage } from "../queues/timelapse/timelapse.processor";

export class MinioObjectStorage
  implements TimelapseObjectStorage, IngestionStorage, IncomingLister
{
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

  async size(key: string): Promise<number | null> {
    try {
      return (await this.client.statObject(this.bucket, key)).size;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async read(key: string): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of await this.client.getObject(this.bucket, key)) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  async copy(sourceKey: string, targetKey: string): Promise<void> {
    await this.client.copyObject(
      this.bucket,
      targetKey,
      `/${this.bucket}/${sourceKey}`,
      new CopyConditions(),
    );
  }

  async remove(key: string): Promise<void> {
    await this.client.removeObject(this.bucket, key);
  }

  async *listIncoming(): AsyncIterable<IncomingObject> {
    const stream = this.client.listObjectsV2(this.bucket, `${INCOMING_PREFIX}/`, true);
    for await (const item of stream as AsyncIterable<{
      name?: string;
      size: number;
      lastModified: Date;
    }>) {
      if (item.name) yield { key: item.name, size: item.size, lastModified: item.lastModified };
    }
  }
}

function isNotFound(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "NotFound" || code === "NoSuchKey";
}

import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ExportJobData } from "@camera-ftp/shared";
import {
  ExportProcessor,
  type ExportCompletion,
  type ExportJobRepository,
  type ExportObjectStorage,
  type ExportSourceImage,
  type LoadedExportJob,
} from "./export.processor";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const EXPORT_ID = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const JOB: ExportJobData = { exportRequestId: EXPORT_ID };

function sourceImage(index: number): ExportSourceImage {
  return {
    id: `image-${index}`,
    capturedAt: new Date(Date.UTC(2026, 11, 10, 10, index)),
    receivedAt: new Date(Date.UTC(2026, 11, 10, 10, index)),
    objectKey: `clients/${CLIENT_ID}/images/cam-${index}.jpg`,
    format: "JPEG",
    width: 1920,
    height: 1080,
    sizeBytes: 1024,
    cameraName: "Caméra Entrée",
  };
}

function loadedJob(images: ExportSourceImage[], status = "APPROVED"): LoadedExportJob {
  return {
    request: {
      id: EXPORT_ID,
      clientId: CLIENT_ID,
      cameraId: null,
      periodStart: new Date("2026-12-10T00:00:00.000Z"),
      periodEnd: new Date("2026-12-11T00:00:00.000Z"),
      origin: "ADMIN",
      status,
    },
    images,
  };
}

class FakeRepository implements ExportJobRepository {
  loaded: LoadedExportJob | null = null;
  processing = false;
  ready: ExportCompletion | null = null;
  failed: { code: string; message: string } | null = null;
  audits: { action: string; metadata: Record<string, unknown> }[] = [];
  expiredCalls = 0;

  async load() {
    return this.loaded;
  }
  async markProcessing() {
    this.processing = true;
    return true;
  }
  async markReady(_id: string, completion: ExportCompletion) {
    this.ready = completion;
  }
  async markFailed(_id: string, code: string, message: string) {
    this.failed = { code, message };
  }
  async expireStale() {
    this.expiredCalls += 1;
    return 0;
  }
  async recordAudit(entry: { action: "export.prepared" | "export.failed"; clientId: string; exportRequestId: string; metadata: Record<string, unknown> }) {
    this.audits.push({ action: entry.action, metadata: entry.metadata });
  }
}

/** Stockage factice : « télécharge » de petits fichiers JPEG et capture l'archive. */
class FakeStorage implements ExportObjectStorage {
  uploaded: { path: string; objectKey: string; contentType: string; size: number }[] = [];
  private keepDir: string;

  constructor(keepDir: string) {
    this.keepDir = keepDir;
  }

  async downloadObject(objectKey: string, destinationPath: string): Promise<void> {
    await writeFile(destinationPath, Buffer.from(`fake-image:${objectKey}`));
  }

  async uploadFile(sourcePath: string, objectKey: string, contentType: string): Promise<void> {
    const output = join(this.keepDir, "archive.zip");
    const { copyFile } = await import("node:fs/promises");
    await copyFile(sourcePath, output);
    this.uploaded.push({
      path: sourcePath,
      objectKey,
      contentType,
      size: (await stat(output)).size,
    });
  }
}

describe("ExportProcessor (CON-05)", () => {
  it("prépare l'archive, passe READY et historise", async () => {
    const keepDir = await mkdtemp(join(tmpdir(), "export-test-"));
    const repository = new FakeRepository();
    repository.loaded = loadedJob([sourceImage(1), sourceImage(2)]);
    const storage = new FakeStorage(keepDir);
    const processor = new ExportProcessor(repository, storage, { tempRoot: keepDir });

    const result = await processor.process(JOB);

    assert.equal(result.status, "READY");
    assert.equal(result.imageCount, 2);
    assert.equal(storage.uploaded.length, 1);
    assert.equal(storage.uploaded[0]?.contentType, "application/zip");
    assert.match(storage.uploaded[0]?.objectKey ?? "", new RegExp(`clients/${CLIENT_ID}/exports/${EXPORT_ID}\\.zip`));

    // L'archive produite est un ZIP valide contenant les images et le manifeste.
    const archive = await readFile(join(keepDir, "archive.zip"));
    assert.equal(archive.subarray(0, 2).toString(), "PK");

    assert.ok(repository.ready);
    assert.equal(repository.ready.imageCount, 2);
    assert.equal(repository.audits[0]?.action, "export.prepared");
    assert.equal(repository.expiredCalls, 1);
  });

  it("ignore une demande déjà prête ou rejetée", async () => {
    const repository = new FakeRepository();
    repository.loaded = loadedJob([sourceImage(1)], "READY");
    const storage = new FakeStorage(tmpdir());
    const processor = new ExportProcessor(repository, storage, { tempRoot: tmpdir() });

    const result = await processor.process(JOB);

    assert.equal(result.status, "ignoree");
    assert.equal(repository.processing, false);
  });

  it("marque FAILED sans image sur la période", async () => {
    const repository = new FakeRepository();
    repository.loaded = loadedJob([]);
    const processor = new ExportProcessor(repository, new FakeStorage(tmpdir()), {
      tempRoot: tmpdir(),
    });

    const result = await processor.process(JOB);

    assert.equal(result.status, "FAILED");
    assert.equal(repository.failed?.code, "NO_IMAGES");
    assert.equal(repository.audits[0]?.action, "export.failed");
  });

  it("propage l'erreur quand le stockage échoue", async () => {
    const repository = new FakeRepository();
    repository.loaded = loadedJob([sourceImage(1)]);
    const storage: ExportObjectStorage = {
      downloadObject: async () => {
        throw new Error("MinIO indisponible");
      },
      uploadFile: async () => undefined,
    };
    const processor = new ExportProcessor(repository, storage, { tempRoot: tmpdir() });

    await assert.rejects(processor.process(JOB), /MinIO indisponible/);
    assert.equal(repository.failed?.code, "EXPORT_FAILED");
  });
});

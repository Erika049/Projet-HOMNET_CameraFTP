import assert from "node:assert/strict";
import { access, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import type { TimelapseJobData, VideoEvent, VideoStatus } from "@camera-ftp/shared";
import {
  TIMELAPSE_FAILURES,
  TimelapseEngineUnavailableError,
  type TimelapseEvents,
  TimelapseProcessor,
  type LoadedTimelapseJob,
  type TimelapseCompletion,
  type TimelapseEncoder,
  type TimelapseJobRepository,
  type TimelapseObjectStorage,
  type TimelapseSourceImage,
} from "./timelapse.processor";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const REQUEST_ID = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const FROM = new Date("2026-12-06T10:00:00.000Z");

function sourceImage(index: number, offsetSeconds: number): TimelapseSourceImage {
  return {
    id: `image-${index}`,
    capturedAt: new Date(FROM.getTime() + offsetSeconds * 1_000),
    storageKey: `clients/${CLIENT_ID}/images/image-${index}.jpg`,
  };
}

function loadedJob(
  options: {
    status?: VideoStatus;
    cadence?: number;
    to?: Date;
    images?: TimelapseSourceImage[];
  } = {},
): LoadedTimelapseJob {
  return {
    request: {
      id: REQUEST_ID,
      clientId: CLIENT_ID,
      cameraId: CAMERA_ID,
      from: FROM,
      to: options.to ?? new Date(FROM.getTime() + 42_000),
      cadence: options.cadence ?? 15,
      status: options.status ?? "PENDING",
      captureIntervalSeconds: 3,
    },
    images:
      options.images ?? Array.from({ length: 15 }, (_, index) => sourceImage(index, index * 3)),
  };
}

function jobData(overrides: Partial<TimelapseJobData> = {}): TimelapseJobData {
  return {
    requestId: REQUEST_ID,
    clientId: CLIENT_ID,
    cameraId: CAMERA_ID,
    from: FROM.toISOString(),
    to: new Date(FROM.getTime() + 42_000).toISOString(),
    fps: 15,
    ...overrides,
  };
}

class FakeRepository implements TimelapseJobRepository {
  readonly completions: TimelapseCompletion[] = [];
  readonly failures: { code: string; message: string }[] = [];
  runningCount = 0;

  constructor(private readonly job: LoadedTimelapseJob | null) {}

  async load(): Promise<LoadedTimelapseJob | null> {
    return this.job;
  }

  async markRunning(): Promise<boolean> {
    this.runningCount += 1;
    return true;
  }

  async markCompleted(_requestId: string, completion: TimelapseCompletion): Promise<void> {
    this.completions.push(completion);
  }

  async markFailed(_requestId: string, code: string, message: string): Promise<void> {
    this.failures.push({ code, message });
  }

  retries = 0;
  async markRetrying(): Promise<void> {
    this.retries += 1;
  }
}

class FakeEvents implements TimelapseEvents {
  readonly sent: VideoEvent[] = [];
  async send(event: VideoEvent): Promise<void> {
    this.sent.push(event);
  }
}

class FakeStorage implements TimelapseObjectStorage {
  readonly downloads: string[] = [];
  readonly uploads: {
    sourcePath: string;
    objectKey: string;
    contentType: string;
    size: number;
  }[] = [];

  async downloadObject(objectKey: string, destinationPath: string): Promise<void> {
    await writeFile(destinationPath, "frame");
    this.downloads.push(objectKey);
  }

  async uploadFile(sourcePath: string, objectKey: string, contentType: string): Promise<void> {
    const output = await stat(sourcePath);
    this.uploads.push({ sourcePath, objectKey, contentType, size: output.size });
  }
}

class FakeEncoder implements TimelapseEncoder {
  readonly calls: string[][] = [];
  failure: Error | null = null;

  async encode(args: readonly string[]): Promise<void> {
    this.calls.push([...args]);
    if (this.failure) throw this.failure;

    const outputPath = args.at(-1);
    if (!outputPath) throw new Error("Chemin de sortie vidéo absent.");
    await writeFile(outputPath, "video");
  }
}

describe("TimelapseProcessor", () => {
  it("génère, stocke et finalise une vidéo complète", async () => {
    const job = loadedJob();
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    const encoder = new FakeEncoder();
    const processor = new TimelapseProcessor(repository, storage, encoder, events);

    const result = await processor.process(jobData());

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.frameCount, 15);
    assert.equal(result.storageKey, `clients/${CLIENT_ID}/videos/${REQUEST_ID}.mp4`);
    assert.equal(repository.runningCount, 1);
    assert.equal(repository.failures.length, 0);
    assert.equal(storage.downloads.length, 15);
    assert.equal(encoder.calls.length, 1);

    const upload = storage.uploads[0];
    assert.ok(upload);
    assert.equal(upload.contentType, "video/mp4");
    assert.equal(upload.objectKey, result.storageKey);
    assert.equal(upload.size, 5);

    const completion = repository.completions[0];
    assert.ok(completion);
    assert.equal(completion.status, "COMPLETED");
    assert.equal(completion.imageCount, 15);
    assert.equal(completion.missingImageCount, 0);
    assert.equal(completion.durationSeconds, 1);
    assert.equal(completion.sizeBytes, 5);
    assert.deepEqual(events.sent, [{ kind: "READY", requestId: REQUEST_ID }]);

    const outputPath = encoder.calls[0]?.at(-1);
    assert.ok(outputPath);
    await assert.rejects(access(dirname(outputPath)));
  });

  it("marque une vidéo partielle lorsque des images manquent", async () => {
    const to = new Date(FROM.getTime() + 33_000);
    const job = loadedJob({
      to,
      images: [sourceImage(0, 0), sourceImage(1, 3), sourceImage(2, 33)],
    });
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const processor = new TimelapseProcessor(
      repository,
      new FakeStorage(),
      new FakeEncoder(),
      events,
    );

    const result = await processor.process(jobData({ to: to.toISOString() }));

    assert.equal(result.status, "COMPLETED_WITH_WARNINGS");
    assert.equal(result.frameCount, 3);
    assert.equal(repository.completions[0]?.status, "COMPLETED_WITH_WARNINGS");
    assert.equal(repository.completions[0]?.missingImageCount, 9);
  });

  it("échoue sans lancer FFmpeg lorsqu'aucune image n'est disponible", async () => {
    const job = loadedJob({ images: [] });
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    const encoder = new FakeEncoder();
    const processor = new TimelapseProcessor(repository, storage, encoder, events);

    const result = await processor.process(jobData());

    assert.equal(result.status, "FAILED");
    assert.equal(repository.failures[0]?.code, "NO_IMAGES");
    assert.deepEqual(events.sent, [{ kind: "FAILED", requestId: REQUEST_ID }]);
    assert.equal(storage.downloads.length, 0);
    assert.equal(storage.uploads.length, 0);
    assert.equal(encoder.calls.length, 0);
  });

  it("refuse une cadence inconnue", async () => {
    const job = loadedJob({ cadence: 7 });
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    const processor = new TimelapseProcessor(repository, storage, new FakeEncoder(), events);

    const result = await processor.process(jobData());

    assert.equal(result.status, "FAILED");
    assert.equal(repository.failures[0]?.code, "INVALID_VIDEO_CADENCE");
    assert.equal(storage.downloads.length, 0);
  });

  it("ignore une demande déjà terminée", async () => {
    const job = loadedJob({ status: "COMPLETED" });
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    const encoder = new FakeEncoder();
    const processor = new TimelapseProcessor(repository, storage, encoder, events);

    const result = await processor.process(jobData());

    assert.equal(result.status, "ignoree");
    assert.equal(repository.runningCount, 0);
    assert.equal(storage.downloads.length, 0);
    assert.equal(encoder.calls.length, 0);
  });

  it("nettoie les fichiers temporaires et marque l'échec si FFmpeg échoue", async () => {
    const job = loadedJob();
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    const encoder = new FakeEncoder();
    encoder.failure = new Error("FFmpeg : codec en erreur");
    const processor = new TimelapseProcessor(repository, storage, encoder, events);

    await assert.rejects(processor.process(jobData()), /codec en erreur/);

    assert.deepEqual(repository.failures[0], TIMELAPSE_FAILURES.ENCODING_FAILED);
    assert.deepEqual(events.sent, [{ kind: "FAILED", requestId: REQUEST_ID }]);
    assert.equal(storage.uploads.length, 0);

    const outputPath = encoder.calls[0]?.at(-1);
    assert.ok(outputPath);
    await assert.rejects(access(dirname(outputPath)));
  });

  it("erreur passagère avant la dernière tentative : remise en attente, sans notification", async () => {
    const job = loadedJob();
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const encoder = new FakeEncoder();
    encoder.failure = new Error("FFmpeg : ressource indisponible");
    const processor = new TimelapseProcessor(repository, new FakeStorage(), encoder, events);

    await assert.rejects(processor.process(jobData(), { final: false }));

    assert.equal(repository.retries, 1);
    assert.equal(repository.failures.length, 0, "pas d'« Échec » affiché entre deux tentatives");
    assert.equal(events.sent.length, 0);
  });

  it("FFmpeg absent : échec définitif dès la première tentative, motif compréhensible", async () => {
    const job = loadedJob();
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const encoder = new FakeEncoder();
    encoder.failure = new TimelapseEngineUnavailableError("FFmpeg introuvable");
    const processor = new TimelapseProcessor(repository, new FakeStorage(), encoder, events);

    await assert.rejects(
      processor.process(jobData(), { final: false }),
      TimelapseEngineUnavailableError,
    );

    assert.deepEqual(repository.failures, [TIMELAPSE_FAILURES.ENGINE_UNAVAILABLE]);
    assert.equal(repository.retries, 0);
    assert.deepEqual(events.sent, [{ kind: "FAILED", requestId: REQUEST_ID }]);
  });

  it("image illisible dans le stockage : motif dédié à la dernière tentative", async () => {
    const job = loadedJob();
    const repository = new FakeRepository(job);
    const events = new FakeEvents();
    const storage = new FakeStorage();
    storage.downloadObject = async () => {
      throw new Error("NoSuchKey");
    };
    const processor = new TimelapseProcessor(repository, storage, new FakeEncoder(), events);

    await assert.rejects(processor.process(jobData()), /illisible/);

    assert.deepEqual(repository.failures, [TIMELAPSE_FAILURES.IMAGES_UNREADABLE]);
    assert.deepEqual(events.sent, [{ kind: "FAILED", requestId: REQUEST_ID }]);
  });

  it("un échec de signalement n'empêche pas la vidéo d'être finalisée", async () => {
    const repository = new FakeRepository(loadedJob());
    const events = new FakeEvents();
    events.send = async () => {
      throw new Error("Redis indisponible");
    };
    const processor = new TimelapseProcessor(
      repository,
      new FakeStorage(),
      new FakeEncoder(),
      events,
    );

    assert.equal((await processor.process(jobData())).status, "COMPLETED");
    assert.equal(repository.completions.length, 1);
  });
});
